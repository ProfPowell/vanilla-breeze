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
 * its origin is listed in GO_ALLOWED_ORIGINS.
 *
 * Until CONTACT_TO is set the endpoint answers 503 and stores nothing.
 */

import express, { Router } from 'express';
import { wrap } from './shared.js';
import { guard, preflight } from './guard.js';
import { queueEmail, isAddress, isPlainObject } from './email.js';

/** Field lengths in characters; `body` is the whole request in bytes. */
export const CONTACT_LIMITS = { name: 200, email: 254, subject: 200, message: 10000, body: 32768 };

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/** A value that is not text counts as missing. */
const text = (value) => (typeof value === 'string' ? value : '');

/**
 * RFC 9457 problem details.
 * @param {import('express').Response} res
 * @param {number} status
 * @param {string} title
 * @param {{ detail?: string, errors?: { detail: string, pointer: string }[] }} [options]
 */
function problem(res, status, title, { detail, errors } = {}) {
  res.status(status).type('application/problem+json')
    .send(JSON.stringify({ type: 'about:blank', title, status, detail, errors }));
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
  else if (CONTROL_CHARACTER.test(name)) fail('name', 'Name must be a single line.');
  else if (name.length > CONTACT_LIMITS.name) fail('name', 'Name must be 200 characters or fewer.');

  if (!email) fail('email', 'Enter your email address.');
  else if (!isAddress(email)) fail('email', 'Enter an email address like name@example.com.');

  if (CONTROL_CHARACTER.test(subject)) fail('subject', 'Subject must be a single line.');
  else if (subject.length > CONTACT_LIMITS.subject) fail('subject', 'Subject must be 200 characters or fewer.');

  if (!message.trim()) fail('message', 'Enter a message.');
  else if (message.length > CONTACT_LIMITS.message) fail('message', 'Message must be 10,000 characters or fewer.');

  return errors.length ? { errors } : { data: { name, email, subject, message } };
}

/**
 * Mount this before the app's own JSON parser: the route reads its body
 * itself, with its own size limit, after the cross-site check.
 */
export function contactRouter(store) {
  const r = Router();

  r.options('/', (req, res) => preflight(req, res, 'POST, OPTIONS'));

  r.post(
    '/',
    // 1. Where does the request come from? Nothing is read before this.
    (req, res, next) => {
      const access = guard(req);
      if (!access.allowed) return problem(res, 403, 'Cross-site request refused');
      res.set(access.cors);
      if (!isAddress(process.env.CONTACT_TO)) {
        return problem(res, 503, 'Contact form not configured', { detail: 'This site has not set up a contact inbox.' });
      }
      next();
    },
    // 2. The body, whatever content type it claims.
    express.json({ limit: CONTACT_LIMITS.body, type: () => true, strict: false }),
    // 3. The form.
    wrap(async (req, res) => {
      if (!isPlainObject(req.body)) return problem(res, 400, 'Body must be a JSON object');

      const checked = validateContact(req.body);
      if (checked.errors) {
        return problem(res, 422, 'Invalid form data', { detail: 'The message was not sent.', errors: checked.errors });
      }

      const result = await queueEmail(store, { to: process.env.CONTACT_TO, template: 'contact-form', data: checked.data });
      if (!result.ok) return problem(res, 502, 'The message could not be sent', { detail: 'Try again later.' });
      res.status(202).json({ status: 'queued', id: result.id });
    }),
  );

  r.all('/', (req, res) => problem(res, 404, 'Not found'));

  // A body that is too large or is not JSON: a problem response, not a 500.
  // eslint-disable-next-line no-unused-vars
  r.use((errObj, req, res, _next) => {
    if (errObj?.type === 'entity.too.large') return problem(res, 413, 'Message too large');
    if (errObj?.type === 'entity.parse.failed') return problem(res, 400, 'Body must be a JSON object');
    console.error('[contact error]', errObj);
    problem(res, 500, 'The message could not be sent');
  });

  return r;
}
