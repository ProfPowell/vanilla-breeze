/**
 * /go/contact — the public contact form endpoint.
 *
 * A page posts the form's own fields: name, email, subject (optional) and
 * message. The recipient is env.CONTACT_TO, set on the server. Nothing in
 * a request can change who receives the message or which template is used,
 * so the endpoint cannot be used to send mail to anyone else.
 *
 * It answers a form, whichever way the form was sent (the form submission
 * contract, admin/specs/form-submission-v1.md, section 11):
 *
 *  - a form with no script posts urlencoded or multipart and the browser
 *    navigates to the answer: a redirect to env.CONTACT_DONE_URL when the
 *    message was sent (or a small page of its own when none is set), and a
 *    page that says what is wrong otherwise;
 *  - a script posts any of the three encodings and reads the answer: 204
 *    with Location (or that small page) when it asked for HTML, the JSON
 *    `{ status: 'queued', id }` otherwise, and RFC 9457 problem details
 *    with one entry per invalid field for an error.
 *
 * A request from another site is refused unless its origin is listed in
 * env.GO_ALLOWED_ORIGINS. That check protects a visitor's browser from
 * being used by another site; it is not spam protection, because a script
 * that is not a browser sends no such headers.
 *
 * The endpoint is closed (503, nothing stored) until it can deliver: it
 * needs CONTACT_TO and a mail transport, or record-only mode by name.
 */

import { json, isPlainObject } from './shared.js';
import { guard, preflight } from './guard.js';
import { readForm, acceptsHtml, seeOther, invalid, refuse, page, donePath, sameOriginReferer } from './form.js';
import { queueEmail, deliveryMode, isAddress, isSingleLine } from './email.js';

/** Field lengths in characters; `body` is the whole request in bytes. */
export const CONTACT_LIMITS = { name: 200, email: 254, subject: 200, message: 10000, body: 32768 };

/** What any method but POST is told. */
const NOT_A_POST = 'This address takes a POST.';

/** A value that is not text counts as missing. */
const text = (value) => (typeof value === 'string' ? value : '');

/** Length in characters (code points), which is what the messages promise. */
const count = (value) => [...value].length;

/**
 * Check a contact submission. At most one error per field, in field order.
 *
 * @param {unknown} body - The parsed request body
 * @returns {{ data: { name: string, email: string, subject: string, message: string }, errors?: undefined }
 *   | { errors: { detail: string, pointer: string }[], data?: undefined }}
 */
export function validateContact(body) {
  const source = isPlainObject(body) ? /** @type {Record<string, unknown>} */ (body) : {};
  const name = text(source.name).trim();
  const email = text(source.email).trim();
  const subject = text(source.subject).trim();
  const message = text(source.message);

  /** @type {{ detail: string, pointer: string }[]} */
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

/**
 * The inbox this endpoint sends to, or null while none is usable.
 * @param {any} env
 * @returns {string | null}
 */
function contactInbox(env) {
  const inbox = typeof env?.CONTACT_TO === 'string' ? env.CONTACT_TO.trim() : '';
  if (!inbox) return null;
  if (!isAddress(inbox)) {
    console.error('[contact] CONTACT_TO is not one email address, so /go/contact stays closed. Use the address alone, with no name.');
    return null;
  }
  return inbox;
}

/**
 * POST /go/contact — send a contact form to the site's own inbox.
 *
 * @param {Request} request
 * @param {any} env
 * @returns {Promise<Response>} For a sent message: a redirect or a small
 *   page for a client that accepts HTML, else 202 `{ status: 'queued', id }`.
 *   For anything else: a page for a navigation, else a problem response.
 */
export async function submitContact(request, env) {
  const access = guard(request, env);
  if (!access.allowed) return refuse(request, 403, 'Requests from another site are not accepted.');

  const { cors } = access;

  const inbox = contactInbox(env);
  if (!env?.VB_KV || !inbox || deliveryMode(env) === 'none') {
    return refuse(request, 503, 'The contact form is not set up on this site.', cors);
  }

  const form = await readForm(request, { limit: CONTACT_LIMITS.body });
  if (!form.ok) return refuse(request, form.status, form.detail, cors);
  // A POST and nothing else. The cross-site check lets a safe method pass,
  // and readForm() reads a GET's fields from its address: a handler wired
  // to every method would otherwise send a message for an image tag. A
  // POST that asks to be read as a PUT or a DELETE (`_method`) is not a
  // contact message either.
  if (form.method !== 'POST') return refuse(request, 405, NOT_A_POST, { ...cors, Allow: 'POST' });

  // What came back is what the client chose to send: each field is read by
  // name and checked, and nothing else in it is used.
  const checked = validateContact(form.data);
  if (checked.errors) return invalid(request, { detail: 'The message was not sent.', errors: checked.errors }, { headers: cors });

  const result = await queueEmail(env, { to: inbox, template: 'contact-form', data: checked.data });
  if (!result.ok) {
    return refuse(request, result.status === 503 ? 503 : 502, 'The message could not be sent. Try again later.', cors);
  }

  if (!acceptsHtml(request)) return json({ status: 'queued', id: result.id }, 202, cors, { cors: false });

  const done = donePath(env?.CONTACT_DONE_URL, 'CONTACT_DONE_URL');
  if (done) return seeOther(request, done, cors);
  return page(200, { title: 'Message sent', messages: ['Thank you. We have your message.'], onward: sameOriginReferer(request) }, cors);
}

/**
 * OPTIONS /go/contact — only a listed origin gets a preflight answer.
 *
 * @param {Request} request
 * @param {any} env
 * @returns {Response}
 */
export function contactPreflight(request, env) {
  return preflight(request, env, 'POST, OPTIONS');
}
