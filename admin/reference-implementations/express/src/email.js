/**
 * /go/email — the internal mail sender.
 *
 * Mail is sent only by server code. There are two ways in:
 *  - queueEmail(store, message)  for code running in this app
 *  - POST /go/email              for other server code, with
 *                                `Authorization: Bearer <GO_EMAIL_SECRET>`
 *
 * No page may call the endpoint. It is mounted without CORS, and while
 * GO_EMAIL_SECRET is unset it answers 401 to every request. A contact form
 * posts to /go/contact, which decides the recipient itself.
 *
 * Two delivery modes (selected by env.EMAIL_SMTP_URL):
 *   nodemailer  — uses EMAIL_SMTP_URL + EMAIL_FROM
 *   stub        — record-only mode, nothing is sent (default when no SMTP
 *                 url is configured; useful for staging)
 *
 * Add other providers (Resend, Postmark, SES) by following the
 * nodemailer block as a template.
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { err, newId, wrap } from './shared.js';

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
export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @param {string} message */
function refuse(message) {
  return { ok: /** @type {const} */ (false), status: 422, code: 'invalid_input', message };
}

let cachedTransport = null;

async function getTransport() {
  if (cachedTransport) return cachedTransport;
  if (!process.env.EMAIL_SMTP_URL) return null;
  // Lazy-load nodemailer so the dev path doesn't require it
  const { createTransport } = await import('nodemailer');
  cachedTransport = createTransport(process.env.EMAIL_SMTP_URL);
  return cachedTransport;
}

/**
 * Record a message and send it when a transport is configured. For server
 * code only: the caller decides the recipient, so the caller must not be
 * a browser.
 *
 * @param {{ putEmail(record: object): void }} store
 * @param {{ to?: unknown, template?: unknown, data?: unknown }} [message]
 * @returns {Promise<
 *   { ok: true, id: string, delivery: 'sent' | 'queued' } |
 *   { ok: false, status: number, code: string, message: string }
 * >} `queued` means recorded and not sent, because no transport is configured.
 */
export async function queueEmail(store, { to, template, data } = {}) {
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
  store.putEmail(record);

  const transport = await getTransport();
  if (!transport) {
    // stub mode — record kept, nothing sent
    console.log(`[email] no transport configured. Recorded ${id} (template=${template})`);
    return { ok: true, id, delivery: 'queued' };
  }

  try {
    const subject = `[${template}] ${(data && (data.subject || data.title)) || 'Notification'}`;
    const info = await transport.sendMail({
      from: process.env.EMAIL_FROM,
      to,
      subject,
      text: TEMPLATES[template](data || {}),
    });
    record.status = 'sent';
    record.providerId = info.messageId;
    store.putEmail(record);
    return { ok: true, id, delivery: 'sent' };
  } catch (e) {
    record.status = 'failed';
    record.lastError = e instanceof Error ? e.message : String(e);
    store.putEmail(record);
    return { ok: false, status: 502, code: 'upstream_error', message: record.lastError };
  }
}

const sha256 = (text) => createHash('sha256').update(text).digest();

/** Does the request carry GO_EMAIL_SECRET as a bearer token? Never, while it is unset. */
function hasServerSecret(req) {
  const expected = process.env.GO_EMAIL_SECRET;
  const given = BEARER.exec(req.get('authorization') ?? '')?.[1]?.trim();
  if (!expected || !given) return false;
  return timingSafeEqual(sha256(given), sha256(expected));
}

export function emailRouter(store) {
  const r = Router();

  r.post('/', wrap(async (req, res) => {
    if (!hasServerSecret(req)) {
      res.set('WWW-Authenticate', 'Bearer');
      return err(res, 401, 'unauthorized', 'A server secret is required');
    }
    if (!isPlainObject(req.body)) {
      return err(res, 400, 'invalid_input', 'Body must be a JSON object');
    }

    const result = await queueEmail(store, req.body);
    if (!result.ok) return err(res, result.status, result.code, result.message);
    res.status(202).json({ status: 'queued', id: result.id });
  }));

  // Nothing else here: no preflight answer, so no page can call it.
  r.all('/', (req, res) => err(res, 404, 'not_found', `${req.method} /go/email has no handler`));

  return r;
}
