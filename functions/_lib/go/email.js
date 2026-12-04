/**
 * /go/email — the internal mail sender.
 *
 * Mail is sent only by server code. There are two ways in:
 *  - queueEmail(env, message)  for code running in this deployment
 *  - POST /go/email            for other server code, with
 *                              `Authorization: Bearer <GO_EMAIL_SECRET>`
 *
 * No page may call the endpoint. It sends no CORS headers, and while
 * GO_EMAIL_SECRET is unset it answers 401 to every request. A contact form
 * posts to /go/contact, which decides the recipient itself.
 *
 * Two delivery modes (selected by which secrets are configured):
 *  1. Resend  — env.RESEND_API_KEY + env.RESEND_FROM
 *  2. None    — record the message in KV and send nothing; useful for staging.
 *
 * Add Postmark, Sendgrid, SES, etc. by following the Resend block as a
 * template. The `template` field names one of the renderers below, the
 * four templates VB names in /docs/extensibility/service-contracts/.
 */

import { json, err, readJson, newId } from './shared.js';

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

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BEARER = /^Bearer\s+(.+)$/i;

/**
 * One email address, on one line.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isAddress(value) {
  return typeof value === 'string'
    && value.length <= 254
    && !CONTROL_CHARACTER.test(value)
    && ADDRESS.test(value);
}

/** @param {unknown} value */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @param {string} message */
function refuse(message) {
  return { ok: /** @type {const} */ (false), status: 422, code: 'invalid_input', message };
}

function saveRecord(env, record) {
  return env.VB_KV.put(`email:${record.id}`, JSON.stringify(record), { expirationTtl: RECORD_TTL });
}

async function deliverViaResend(env, to, template, data) {
  const subject = `[${template}] ${(data && (data.subject || data.title)) || 'Notification'}`;
  const text = TEMPLATES[template](data || {});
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
 * Record a message and send it when a transport is configured. For server
 * code only: the caller decides the recipient, so the caller must not be
 * a browser.
 *
 * @param {{ VB_KV: any, RESEND_API_KEY?: string, RESEND_FROM?: string }} env
 * @param {{ to?: unknown, template?: unknown, data?: unknown }} [message]
 * @returns {Promise<
 *   { ok: true, id: string, delivery: 'sent' | 'queued' } |
 *   { ok: false, status: number, code: string, message: string }
 * >} `queued` means recorded and not sent, because no transport is configured.
 */
export async function queueEmail(env, { to, template, data } = {}) {
  if (!isAddress(to)) return refuse('to must be one email address');
  if (typeof template !== 'string' || !Object.hasOwn(TEMPLATES, template)) {
    return refuse('template is not registered');
  }
  if (data != null && !isPlainObject(data)) return refuse('data must be an object');

  const id = newId('msg');
  const record = {
    id,
    to,
    template,
    data: data ?? {},
    queuedAt: new Date().toISOString(),
    status: 'queued',
  };

  // Persist the record so admins can audit.
  await saveRecord(env, record);

  if (!(env.RESEND_API_KEY && env.RESEND_FROM)) {
    console.log(`[email] no transport configured. Recorded ${id} (template=${template})`);
    return { ok: true, id, delivery: 'queued' };
  }

  // A transport that cannot be reached is a failed send, not an exception.
  const result = await deliverViaResend(env, to, template, data)
    .catch((error) => ({ ok: false, status: 0, body: { message: String(error?.message ?? error) } }));
  if (!result.ok) {
    record.status = 'failed';
    record.lastError = result.body;
    await saveRecord(env, record);
    const reason = result.status ? `Resend returned ${result.status}` : 'Resend could not be reached';
    return { ok: false, status: 502, code: 'upstream_error', message: reason };
  }
  record.status = 'sent';
  record.providerId = result.body?.id;
  await saveRecord(env, record);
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

/** Does the request carry the server secret? Never, while none is configured. */
async function hasServerSecret(request, env) {
  const expected = env?.GO_EMAIL_SECRET;
  if (typeof expected !== 'string' || expected === '') return false;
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
