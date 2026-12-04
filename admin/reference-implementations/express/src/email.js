/**
 * /go/email — the internal mail sender.
 *
 * Mail is sent only by server code. There are two ways in:
 *  - queueEmail(store, message)  for code running in this app
 *  - POST /go/email              for other server code, with
 *                                `Authorization: Bearer <GO_EMAIL_SECRET>`
 *
 * No page may call the endpoint. It is mounted without CORS, and while
 * GO_EMAIL_SECRET is unset (or shorter than 16 characters) it answers 401
 * to every request, before it reads anything. A contact form posts to
 * /go/contact, which decides the recipient itself.
 *
 * Delivery, chosen by configuration:
 *   nodemailer   — EMAIL_SMTP_URL + EMAIL_FROM
 *   record only  — GO_EMAIL_RECORD_ONLY=1: the message is kept in the
 *                  store and not sent. For development and staging; it has
 *                  to be asked for.
 *   neither      — nothing is accepted (503). The code never reports a
 *                  message as queued when nobody will receive it.
 *
 * Add other providers (Resend, Postmark, SES) by following the
 * nodemailer block as a template.
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import express, { Router } from 'express';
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

/** A shorter secret could be guessed: there is no limit on wrong attempts. */
export const MIN_SECRET_LENGTH = 16;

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
export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @param {unknown} value */
export function isOn(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value ?? '').trim().toLowerCase());
}

/**
 * How a message would be delivered with the current configuration.
 * @returns {'send' | 'record' | 'none'}
 */
export function deliveryMode() {
  if (isOn(process.env.GO_EMAIL_RECORD_ONLY)) return 'record';
  return process.env.EMAIL_SMTP_URL ? 'send' : 'none';
}

/** @param {string} message */
function refuse(message) {
  return { ok: /** @type {const} */ (false), status: 422, code: 'invalid_input', message };
}

let cachedTransport = null;

async function getTransport() {
  if (cachedTransport) return cachedTransport;
  // Lazy-load nodemailer so the dev path doesn't require it
  const { createTransport } = await import('nodemailer');
  cachedTransport = createTransport(process.env.EMAIL_SMTP_URL);
  return cachedTransport;
}

/**
 * Record a message and send it. For server code only: the caller decides
 * the recipient, so the caller must not be a browser.
 *
 * @param {{ putEmail(record: object): void }} store
 * @param {{ to?: unknown, template?: unknown, data?: unknown }} [message]
 * @returns {Promise<
 *   { ok: true, id: string, delivery: 'sent' | 'queued' } |
 *   { ok: false, status: number, code: string, message: string }
 * >} `queued` means recorded and not sent, in record-only mode.
 */
export async function queueEmail(store, { to, template, data } = {}) {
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

  const mode = deliveryMode();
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
  store.putEmail(record);

  if (mode === 'record') {
    console.log(`[email] record-only mode. Recorded ${id} (template=${template})`);
    return { ok: true, id, delivery: 'queued' };
  }

  try {
    const transport = await getTransport();
    const info = await transport.sendMail({ from: process.env.EMAIL_FROM, to, subject, text });
    record.status = 'sent';
    record.providerId = info.messageId;
    store.putEmail(record);
    return { ok: true, id, delivery: 'sent' };
  } catch (e) {
    record.status = 'failed';
    record.lastError = e instanceof Error ? e.message : String(e);
    store.putEmail(record);
    return { ok: false, status: 502, code: 'upstream_error', message: 'The mail transport refused the message' };
  }
}

const sha256 = (text) => createHash('sha256').update(text).digest();

/** The configured secret, or '' when none is usable. */
export function serverSecret() {
  const secret = (process.env.GO_EMAIL_SECRET ?? '').trim();
  return secret.length >= MIN_SECRET_LENGTH ? secret : '';
}

/** Does the request carry GO_EMAIL_SECRET as a bearer token? Never, while it is unset. */
function hasServerSecret(req) {
  const expected = serverSecret();
  const given = BEARER.exec(req.get('authorization') ?? '')?.[1]?.trim();
  if (!expected || !given) return false;
  return timingSafeEqual(sha256(given), sha256(expected));
}

/**
 * Mount this before the app's own JSON parser and before any CORS
 * middleware: the secret is checked before anything is read, and the
 * route answers no preflight.
 */
export function emailRouter(store) {
  const r = Router();

  r.post(
    '/',
    // 1. The secret. Nothing is read before this.
    (req, res, next) => {
      if (hasServerSecret(req)) return next();
      res.set('WWW-Authenticate', 'Bearer');
      err(res, 401, 'unauthorized', 'A server secret is required');
    },
    // 2. The body.
    express.json({ limit: '64kb' }),
    // 3. The message.
    wrap(async (req, res) => {
      if (!isPlainObject(req.body)) {
        return err(res, 400, 'invalid_input', 'Body must be a JSON object');
      }
      const result = await queueEmail(store, req.body);
      if (!result.ok) return err(res, result.status, result.code, result.message);
      res.status(202).json({ status: 'queued', id: result.id });
    }),
  );

  // Nothing else here: no preflight answer, so no page can call it.
  r.all('/', (req, res) => err(res, 404, 'not_found', `${req.method} /go/email has no handler`));

  // A body the parser refused is the caller's error, with the parser's status.
  // eslint-disable-next-line no-unused-vars
  r.use((errObj, req, res, _next) => {
    const status = Number(errObj?.status ?? errObj?.statusCode);
    if (status >= 400 && status < 500) {
      return err(res, status, 'invalid_input', 'Body must be valid JSON within the size limit');
    }
    console.error('[email error]', errObj);
    err(res, 500, 'internal', 'Internal error');
  });

  return r;
}
