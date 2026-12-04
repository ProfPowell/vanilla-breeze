/**
 * /go/contact — the public contact form endpoint.
 *
 * A page posts the form's own fields: name, email, subject (optional) and
 * message. The recipient is env.CONTACT_TO, set on the server. Nothing in
 * a request can change who receives the message or which template is used,
 * so the endpoint cannot be used to send mail to anyone else.
 *
 * It answers a form, so its errors are RFC 9457 problem details with one
 * entry per invalid field. A request from another site is refused unless
 * its origin is listed in env.GO_ALLOWED_ORIGINS. That check protects a
 * visitor's browser from being used by another site; it is not spam
 * protection, because a script that is not a browser sends no such headers.
 *
 * The endpoint is closed (503, nothing stored) until it can deliver: it
 * needs CONTACT_TO and a mail transport, or record-only mode by name.
 */

import { json, isPlainObject } from './shared.js';
import { guard, preflight } from './guard.js';
import { problem } from './problem.js';
import { queueEmail, deliveryMode, isAddress, isSingleLine } from './email.js';

/** Field lengths in characters; `body` is the whole request in bytes. */
export const CONTACT_LIMITS = { name: 200, email: 254, subject: 200, message: 10000, body: 32768 };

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
 * Read the request body as text, giving up as soon as it passes the limit.
 *
 * @param {Request} request
 * @param {number} limit - Bytes
 * @returns {Promise<string | null>} null when the body is larger than the limit
 */
async function readBody(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) return null;
  if (!request.body) return '';

  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** @param {string} raw */
function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/**
 * POST /go/contact — send a contact form to the site's own inbox.
 *
 * @param {Request} request
 * @param {any} env
 * @returns {Promise<Response>} 202 `{ status: 'queued', id }`, or a problem response
 */
export async function submitContact(request, env) {
  const access = guard(request, env);
  if (!access.allowed) return problem(403, { detail: 'Requests from another site are not accepted.' });

  const { cors } = access;
  /** @param {number} status @param {{ detail?: string, errors?: { detail: string, pointer: string }[] }} [options] */
  const fail = (status, options = {}) => problem(status, { ...options, headers: cors });

  const inbox = contactInbox(env);
  if (!env?.VB_KV || !inbox || deliveryMode(env) === 'none') {
    return fail(503, { detail: 'The contact form is not set up on this site.' });
  }

  const raw = await readBody(request, CONTACT_LIMITS.body);
  if (raw === null) return fail(413, { detail: 'The request is larger than 32 KB.' });

  const body = parseJson(raw);
  if (!isPlainObject(body)) return fail(400, { detail: 'The body must be a JSON object.' });

  const checked = validateContact(body);
  if (checked.errors) return fail(422, { detail: 'The message was not sent.', errors: checked.errors });

  const result = await queueEmail(env, { to: inbox, template: 'contact-form', data: checked.data });
  if (!result.ok) {
    return fail(result.status === 503 ? 503 : 502, { detail: 'The message could not be sent. Try again later.' });
  }

  return json({ status: 'queued', id: result.id }, 202, cors, { cors: false });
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
