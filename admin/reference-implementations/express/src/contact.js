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
import { wrap, toRequest, sendResponse } from './shared.js';
import { guard, preflight } from './guard.js';
import { readForm, acceptsHtml, seeOther, invalid, refuse, page, donePath, sameOriginReferer } from './form.js';
import { queueEmail, deliveryMode, isAddress, isSingleLine } from './email.js';

/** Field lengths in characters; `body` is the whole request in bytes. */
export const CONTACT_LIMITS = { name: 200, email: 254, subject: 200, message: 10000, body: 32768 };

/** A value that is not text counts as missing. */
const text = (value) => (typeof value === 'string' ? value : '');

/** Length in characters (code points), which is what the messages promise. */
const count = (value) => [...value].length;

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

/**
 * Mount this before the app's own JSON parser and before any CORS
 * middleware: the route checks where the request came from, then reads
 * its body itself with its own size limit.
 *
 * The answers are those of the live endpoint, made by the same helpers
 * (form.js): a redirect or a small page for a form posted without script,
 * JSON for a script, and for an error a page or problem JSON.
 */
export function contactRouter(store) {
  const r = Router();

  r.options('/', (req, res) => preflight(req, res, 'POST, OPTIONS'));

  r.post(
    '/',
    // 1. Where does the request come from? Nothing is read before this.
    (req, res, next) => {
      const request = toRequest(req);
      const access = guard(req);
      if (!access.allowed) return sendResponse(res, refuse(request, 403, 'Requests from another site are not accepted.'));
      res.locals.cors = access.cors;
      if (!contactInbox() || deliveryMode() === 'none') {
        return sendResponse(res, refuse(request, 503, 'The contact form is not set up on this site.', access.cors));
      }
      next();
    },
    // 2. The body as bytes, whatever content type it claims.
    express.raw({ limit: CONTACT_LIMITS.body, type: () => true }),
    // 3. The form: urlencoded, multipart or JSON.
    wrap(async (req, res) => {
      const { cors } = res.locals;
      const request = toRequest(req);
      const form = await readForm(request, { limit: CONTACT_LIMITS.body });
      if (!form.ok) return sendResponse(res, refuse(request, form.status, form.detail, cors));
      // A POST that asks to be read as a PUT or a DELETE (`_method`) is not a contact message.
      if (form.method !== 'POST') return sendResponse(res, refuse(request, 405, 'This address takes a POST.', { ...cors, Allow: 'POST' }));

      // What came back is what the client chose to send: each field is read
      // by name and checked, and nothing else in it is used.
      const checked = validateContact(form.data);
      if (checked.errors) {
        return sendResponse(res, invalid(request, { detail: 'The message was not sent.', errors: checked.errors }, { headers: cors }));
      }

      const result = await queueEmail(store, { to: contactInbox(), template: 'contact-form', data: checked.data });
      if (!result.ok) {
        return sendResponse(res, refuse(request, result.status === 503 ? 503 : 502, 'The message could not be sent. Try again later.', cors));
      }

      if (!acceptsHtml(request)) return res.set(cors).status(202).json({ status: 'queued', id: result.id });

      const done = donePath(process.env.CONTACT_DONE_URL, 'CONTACT_DONE_URL');
      if (done) return sendResponse(res, seeOther(request, done, cors));
      return sendResponse(res, page(200, { title: 'Message sent', messages: ['Thank you. We have your message.'], onward: sameOriginReferer(request) }, cors));
    }),
  );

  r.all('/', (req, res) => sendResponse(res, refuse(toRequest(req), 404, 'There is nothing here for that method.')));

  // A body the parser refused (too large, an encoding it does not support,
  // broken compression) is the caller's error: a page for a form posted
  // without script, a problem response otherwise, never a 500.
  // eslint-disable-next-line no-unused-vars
  r.use((errObj, req, res, _next) => {
    const request = toRequest(req);
    const status = Number(errObj?.status ?? errObj?.statusCode);
    if (status === 413) return sendResponse(res, refuse(request, 413, 'The request is larger than 32 KB.', res.locals.cors));
    if (status >= 400 && status < 500) return sendResponse(res, refuse(request, status, 'The body could not be read.', res.locals.cors));
    console.error('[contact error]', errObj);
    return sendResponse(res, refuse(request, 500, 'Something went wrong on the server.'));
  });

  return r;
}
