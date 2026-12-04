/**
 * /go/contact — the public contact form endpoint.
 *
 * A page posts the form's own fields: name, email, subject (optional) and
 * message. The recipient is CONTACT_TO, set on the server. Nothing in a
 * request can change who receives the message or which template is used,
 * so the endpoint cannot be used to send mail to anyone else.
 *
 * It answers a form, so its errors are RFC 9457 problem details with one
 * entry per invalid field. A request from another site is refused unless
 * its origin is listed in GO_ALLOWED_ORIGINS. That check protects a
 * visitor's browser from being used by another site; it is not spam
 * protection, because a script that is not a browser sends no such headers.
 *
 * The endpoint is closed (503, nothing stored) until it can deliver: it
 * needs CONTACT_TO and a mail transport, or record-only mode by name.
 */

import express, { Router } from 'express';
import { wrap } from './shared.js';
import { guard, preflight } from './guard.js';
import { queueEmail, deliveryMode, isAddress, isSingleLine, isPlainObject } from './email.js';

/** Field lengths in characters; `body` is the whole request in bytes. */
export const CONTACT_LIMITS = { name: 200, email: 254, subject: 200, message: 10000, body: 32768 };

const STATUS_PHRASE = {
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
};

/** A value that is not text counts as missing. */
const text = (value) => (typeof value === 'string' ? value : '');

/** Length in characters (code points), which is what the messages promise. */
const count = (value) => [...value].length;

/**
 * RFC 9457 problem details. With no problem type of its own, the title is
 * the HTTP status phrase and the specifics go in `detail`.
 *
 * @param {import('express').Response} res
 * @param {number} status
 * @param {{ detail?: string, errors?: { detail: string, pointer: string }[] }} [options]
 */
function problem(res, status, { detail, errors } = {}) {
  res.status(status).type('application/problem+json')
    .send(JSON.stringify({ type: 'about:blank', title: STATUS_PHRASE[status] ?? 'Error', status, detail, errors }));
}

/**
 * Check a contact submission. At most one error per field, in field order.
 * @param {Record<string, unknown>} body
 */
export function validateContact(body) {
  const name = text(body.name).trim();
  const email = text(body.email).trim();
  const subject = text(body.subject).trim();
  const message = text(body.message);

  const errors = [];
  const fail = (field, detail) => errors.push({ detail, pointer: `#/${field}` });

  if (!name) fail('name', 'Enter your name.');
  else if (!isSingleLine(name)) fail('name', 'Name must be a single line.');
  else if (count(name) > CONTACT_LIMITS.name) fail('name', 'Name must be 200 characters or fewer.');

  if (!email) fail('email', 'Enter your email address.');
  else if (!isAddress(email)) fail('email', 'Enter an email address like name@example.com.');

  if (!isSingleLine(subject)) fail('subject', 'Subject must be a single line.');
  else if (count(subject) > CONTACT_LIMITS.subject) fail('subject', 'Subject must be 200 characters or fewer.');

  if (!message.trim()) fail('message', 'Enter a message.');
  else if (count(message) > CONTACT_LIMITS.message) fail('message', 'Message must be 10,000 characters or fewer.');

  return errors.length ? { errors } : { data: { name, email, subject, message } };
}

/** The inbox this endpoint sends to, or '' while none is usable. */
export function contactInbox() {
  const inbox = (process.env.CONTACT_TO ?? '').trim();
  return isAddress(inbox) ? inbox : '';
}

/** @param {unknown} raw */
function parseJson(raw) {
  try {
    return JSON.parse(typeof raw === 'string' ? raw : '');
  } catch {
    return undefined;
  }
}

/**
 * Mount this before the app's own JSON parser and before any CORS
 * middleware: the route checks where the request came from, then reads
 * its body itself with its own size limit.
 */
export function contactRouter(store) {
  const r = Router();

  r.options('/', (req, res) => preflight(req, res, 'POST, OPTIONS'));

  r.post(
    '/',
    // 1. Where does the request come from? Nothing is read before this.
    (req, res, next) => {
      const access = guard(req);
      if (!access.allowed) return problem(res, 403, { detail: 'Requests from another site are not accepted.' });
      res.set(access.cors);
      if (!contactInbox() || deliveryMode() === 'none') {
        return problem(res, 503, { detail: 'The contact form is not set up on this site.' });
      }
      next();
    },
    // 2. The body as text, whatever content type it claims.
    express.text({ limit: CONTACT_LIMITS.body, type: () => true }),
    // 3. The form.
    wrap(async (req, res) => {
      const body = parseJson(req.body);
      if (!isPlainObject(body)) return problem(res, 400, { detail: 'The body must be a JSON object.' });

      const checked = validateContact(body);
      if (checked.errors) {
        return problem(res, 422, { detail: 'The message was not sent.', errors: checked.errors });
      }

      const result = await queueEmail(store, { to: contactInbox(), template: 'contact-form', data: checked.data });
      if (!result.ok) {
        return problem(res, result.status === 503 ? 503 : 502, { detail: 'The message could not be sent. Try again later.' });
      }
      res.status(202).json({ status: 'queued', id: result.id });
    }),
  );

  r.all('/', (req, res) => problem(res, 404));

  // A body the parser refused (too large, a charset or an encoding it does
  // not support, broken compression) is the caller's error: a problem
  // response with the parser's status, never a 500.
  // eslint-disable-next-line no-unused-vars
  r.use((errObj, req, res, _next) => {
    const status = Number(errObj?.status ?? errObj?.statusCode);
    if (status === 413) return problem(res, 413, { detail: 'The request is larger than 32 KB.' });
    if (status >= 400 && status < 500) return problem(res, status, { detail: 'The body could not be read.' });
    console.error('[contact error]', errObj);
    problem(res, 500);
  });

  return r;
}
