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
 * its origin is listed in env.GO_ALLOWED_ORIGINS.
 *
 * Until CONTACT_TO is set the endpoint answers 503 and stores nothing.
 */

import { json, isPlainObject } from './shared.js';
import { guard, preflight } from './guard.js';
import { problem } from './problem.js';
import { queueEmail, isAddress } from './email.js';

/** Field lengths in characters; `body` is the whole request in bytes. */
export const CONTACT_LIMITS = { name: 200, email: 254, subject: 200, message: 10000, body: 32768 };

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/** A value that is not text counts as missing. */
const text = (value) => (typeof value === 'string' ? value : '');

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
  if (!access.allowed) return problem(403, 'Cross-site request refused');

  const { cors } = access;
  /** @type {typeof problem} */
  const fail = (status, title, options = {}) => problem(status, title, { ...options, headers: cors });

  if (!env?.VB_KV || !isAddress(env?.CONTACT_TO)) {
    return fail(503, 'Contact form not configured', { detail: 'This site has not set up a contact inbox.' });
  }

  const raw = await readBody(request, CONTACT_LIMITS.body);
  if (raw === null) return fail(413, 'Message too large');

  const body = parseJson(raw);
  if (!isPlainObject(body)) return fail(400, 'Body must be a JSON object');

  const checked = validateContact(body);
  if (checked.errors) {
    return fail(422, 'Invalid form data', { detail: 'The message was not sent.', errors: checked.errors });
  }

  const result = await queueEmail(env, { to: env.CONTACT_TO, template: 'contact-form', data: checked.data });
  if (!result.ok) return fail(502, 'The message could not be sent', { detail: 'Try again later.' });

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
