/**
 * /go/email — the internal mail sender.
 *
 * Mail is sent only by server code. There are two ways in:
 *  - queueEmail(env, message)  for code running in this deployment
 *  - POST /go/email            for other server code, with
 *                              `Authorization: Bearer <GO_EMAIL_SECRET>`
 *
 * No page may call the endpoint. It sends no CORS headers, and while
 * GO_EMAIL_SECRET is unset (or shorter than 16 characters) it answers 401
 * to every request. A contact form posts to /go/contact, which decides the
 * recipient itself.
 *
 * Delivery, chosen by configuration:
 *  1. Resend       — env.RESEND_API_KEY + env.RESEND_FROM
 *  2. Record only  — env.GO_EMAIL_RECORD_ONLY=1: the message is written to
 *                    KV and not sent. For staging; it has to be asked for.
 *  3. Neither      — nothing is accepted (503). The code never reports a
 *                    message as queued when nobody will receive it.
 *
 * Add Postmark, Sendgrid, SES, etc. by following the Resend block as a
 * template. The `template` field names one of the renderers below, the
 * four templates VB names in /docs/extensibility/service-contracts/.
 */

import { json, err, readJson, newId, isPlainObject } from './shared.js';

const TEMPLATES = {
  'page-watch-update': (d) =>
    `${d.pageTitle || 'A page you are watching'} was updated.\n\n${d.changeDescription || ''}\n\nVisit: ${d.pageUrl || ''}`,
  'goodurl-digest': (d) =>
    `Daily link stewardship digest.\n\nScore: ${d.score ?? 'n/a'} (${d.trend || ''})\nItems: ${(d.items || []).length}`,
  'contact-form': (d) =>
    `New contact-form submission\n\nFrom: ${d.name} <${d.email}>\nSubject: ${d.subject || '(none)'}\n\n${d.message || ''}`,
  'newsletter-welcome': (d) =>
    `Welcome! You're subscribed to: ${(d.lists || []).join(', ') || '(no lists)'}.`,
};

/** Audit records expire after 30 days. */
const RECORD_TTL = 60 * 60 * 24 * 30;

/** A shorter secret could be guessed: there is no limit on wrong attempts. */
const MIN_SECRET_LENGTH = 16;

/** Control characters, and the line and paragraph separators. */
const LINE_BREAK_OR_CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** Characters that are invisible and never part of an address. */
const INVISIBLE = /[\u200b-\u200f\u2060\ufeff]/;
/** One address: nothing that would make it a list or a display name. */
const ADDRESS = /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@,;:<>()[\]"\\]+$/;
const BEARER = /^Bearer\s+(.+)$/i;

/**
 * Text that fits on one line: no control characters and no line breaks,
 * including the Unicode ones.
 * @param {string} value
 * @returns {boolean}
 */
export function isSingleLine(value) {
  return !LINE_BREAK_OR_CONTROL.test(value);
}

/**
 * One email address, and nothing more: not a list, not a display name.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isAddress(value) {
  return typeof value === 'string'
    && value.length <= 254
    && isSingleLine(value)
    && !INVISIBLE.test(value)
    && ADDRESS.test(value);
}

/** @param {unknown} value */
function isOn(value) {
  return value === true || ['1', 'true', 'yes', 'on'].includes(String(value ?? '').trim().toLowerCase());
}

/**
 * How a message would be delivered with this configuration.
 * @param {any} env
 * @returns {'send' | 'record' | 'none'}
 */
export function deliveryMode(env) {
  if (isOn(env?.GO_EMAIL_RECORD_ONLY)) return 'record';
  return env?.RESEND_API_KEY && env?.RESEND_FROM ? 'send' : 'none';
}

/** @param {string} message */
function refuse(message) {
  return { ok: /** @type {const} */ (false), status: 422, code: 'invalid_input', message };
}

function saveRecord(env, record) {
  return env.VB_KV.put(`email:${record.id}`, JSON.stringify(record), { expirationTtl: RECORD_TTL });
}

/** The audit record of a sent message is best-effort: a storage fault must not stop the mail. */
async function audit(env, record) {
  try {
    await saveRecord(env, record);
  } catch (error) {
    console.error(`[email] could not write the audit record ${record.id}:`, String(error?.message ?? error));
  }
}

async function deliverViaResend(env, to, subject, text) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: env.RESEND_FROM,
      to,
      subject,
      text,
    }),
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}

/**
 * Record a message and send it. For server code only: the caller decides
 * the recipient, so the caller must not be a browser.
 *
 * @param {any} env
 * @param {{ to?: unknown, template?: unknown, data?: unknown }} [message]
 * @returns {Promise<
 *   { ok: true, id: string, delivery: 'sent' | 'queued' } |
 *   { ok: false, status: number, code: string, message: string }
 * >} `queued` means recorded and not sent, in record-only mode.
 */
export async function queueEmail(env, { to, template, data } = {}) {
  if (!isAddress(to)) return refuse('to must be one email address');
  if (typeof template !== 'string' || !Object.hasOwn(TEMPLATES, template)) {
    return refuse('template is not registered');
  }
  if (data != null && !isPlainObject(data)) return refuse('data must be an object');
  const fields = /** @type {Record<string, unknown>} */ (data ?? {});

  // Render before anything is stored or sent: data that does not fit the
  // template is the caller's mistake, not a delivery failure.
  let text;
  try {
    text = String(TEMPLATES[template](fields));
  } catch {
    return refuse('data does not fit the template');
  }
  const title = fields.subject || fields.title || 'Notification';
  const subject = `[${template}] ${String(title).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')}`;

  const mode = deliveryMode(env);
  if (mode === 'none') {
    return { ok: false, status: 503, code: 'service_unavailable', message: 'No mail transport is configured' };
  }

  const id = newId('msg');
  const record = {
    id,
    to,
    template,
    data: fields,
    queuedAt: new Date().toISOString(),
    status: 'queued',
  };

  if (mode === 'record') {
    // The record is the delivery here, so it has to be written.
    try {
      await saveRecord(env, record);
    } catch (error) {
      console.error(`[email] could not record ${id}:`, String(error?.message ?? error));
      return { ok: false, status: 503, code: 'service_unavailable', message: 'The message could not be recorded' };
    }
    console.log(`[email] record-only mode. Recorded ${id} (template=${template})`);
    return { ok: true, id, delivery: 'queued' };
  }

  await audit(env, record);

  // A transport that cannot be reached is a failed send, not an exception.
  const result = await deliverViaResend(env, to, subject, text)
    .catch((error) => ({ ok: false, status: 0, body: { message: String(error?.message ?? error) } }));
  if (!result.ok) {
    record.status = 'failed';
    record.lastError = result.body;
    await audit(env, record);
    const reason = result.status ? `Resend returned ${result.status}` : 'Resend could not be reached';
    return { ok: false, status: 502, code: 'upstream_error', message: reason };
  }
  record.status = 'sent';
  record.providerId = result.body?.id;
  await audit(env, record);
  return { ok: true, id, delivery: 'sent' };
}

/** @param {string} text */
async function digest(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/**
 * Compare two secrets without revealing, through timing, how much matched:
 * both are hashed, and every byte of the hashes is compared.
 * @param {string} given
 * @param {string} expected
 */
async function sameSecret(given, expected) {
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

/**
 * The configured secret, or null when none is usable. White space around
 * it is dropped: a value pasted with a trailing newline should still work.
 */
function serverSecret(env) {
  const secret = typeof env?.GO_EMAIL_SECRET === 'string' ? env.GO_EMAIL_SECRET.trim() : '';
  if (!secret) return null;
  if (secret.length < MIN_SECRET_LENGTH) {
    console.error(`[email] GO_EMAIL_SECRET is shorter than ${MIN_SECRET_LENGTH} characters, so /go/email stays closed. Use a long random value.`);
    return null;
  }
  return secret;
}

/** Does the request carry the server secret? Never, while none is configured. */
async function hasServerSecret(request, env) {
  const expected = serverSecret(env);
  if (!expected) return false;
  const given = BEARER.exec(request.headers.get('authorization') ?? '')?.[1]?.trim();
  if (!given) return false;
  return sameSecret(given, expected);
}

/**
 * POST /go/email — `{ to, template, data }` from server code that holds
 * the secret. Nothing is read, stored or sent before the secret is checked.
 *
 * @param {Request} request
 * @param {any} env
 * @returns {Promise<Response>}
 */
export async function sendEmail(request, env) {
  if (!(await hasServerSecret(request, env))) {
    return err(401, 'unauthorized', 'A server secret is required', {
      cors: false,
      headers: { 'WWW-Authenticate': 'Bearer' },
    });
  }
  if (!env?.VB_KV) {
    return err(503, 'service_unavailable', 'VB_KV binding is not configured', { cors: false });
  }

  const body = await readJson(request);
  if (!isPlainObject(body)) {
    return err(400, 'invalid_input', 'Body must be a JSON object', { cors: false });
  }

  const result = await queueEmail(env, body);
  if (!result.ok) return err(result.status, result.code, result.message, { cors: false });
  return json({ status: 'queued', id: result.id }, 202, {}, { cors: false });
}
