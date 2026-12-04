#!/usr/bin/env node
/**
 * VB /go/* dev stub — single-file Node.js server with in-memory storage.
 *
 * Implements every endpoint from /docs/extensibility/service-contracts/ so you
 * can develop notification-wc, page-watch, contact forms, newsletter UI,
 * etc. against a real responding backend without provisioning anything.
 *
 * No persistence. State resets on restart. Seeded with a handful of
 * sample notifications and feed items.
 *
 * Usage:
 *   node admin/reference-implementations/dev-stub/server.mjs
 *   PORT=3010 node admin/reference-implementations/dev-stub/server.mjs
 *
 * Then point VBService at it from your page:
 *   VBService.configure({ baseUrl: 'http://localhost:3010/go' });
 *
 * CORS is wide open (Access-Control-Allow-Origin: *) on the read and
 * subscription endpoints so a page served at https://vb.test can reach
 * this stub at http://localhost:3010. Dev-only.
 *
 * The two mail endpoints follow the real contract instead:
 *   POST /go/contact  the one a page calls. It records a message for
 *                     CONTACT_TO whatever the request says, and accepts a
 *                     post from this origin or one in GO_ALLOWED_ORIGINS
 *                     (default: https://vb.test).
 *   POST /go/email    for server code. It needs
 *                     `Authorization: Bearer <GO_EMAIL_SECRET>` and answers
 *                     401 to everyone while that variable is unset.
 */

import { createServer } from 'node:http';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 3010);

/** The inbox /go/contact sends to. A real backend has no default: unset means closed. */
const CONTACT_TO = (process.env.CONTACT_TO ?? '').trim() || 'dev-inbox@example.test';
/**
 * Origins, other than this server's own, that may post to /go/contact.
 * Each entry is reduced to its origin; "null" and anything that is not a
 * URL list nothing.
 */
const ALLOWED_ORIGINS = new Set();
for (const entry of (process.env.GO_ALLOWED_ORIGINS ?? 'https://vb.test').split(',')) {
  try {
    const { origin } = new URL(entry.trim());
    if (origin !== 'null') ALLOWED_ORIGINS.add(origin);
  } catch {
    // Not a URL: it lists nothing.
  }
}
/**
 * Bearer token for /go/email. No default: without it the endpoint stays
 * closed, and so does a value shorter than 16 characters, which could be
 * guessed.
 */
const EMAIL_SECRET = (process.env.GO_EMAIL_SECRET ?? '').trim();
const SECRET_USABLE = EMAIL_SECRET.length >= 16;
const EMAIL_TEMPLATES = ['page-watch-update', 'goodurl-digest', 'contact-form', 'newsletter-welcome'];
const CONTACT_LIMITS = { name: 200, email: 254, subject: 200, message: 10000, body: 32768 };

// ── In-memory state ─────────────────────────────────────────────────

/** @type {Array<{id: string, type: string, title: string, body: string, url: string|null, date: string, read: boolean, dismissed: boolean, priority: string, expires: string|null}>} */
const notifications = [
  {
    id: 'release-3.0',
    type: 'update',
    title: 'v3.0 Released',
    body: 'New notification system and service layer.',
    url: '/changelog#v3',
    date: '2026-04-10T00:00:00Z',
    read: false,
    dismissed: false,
    priority: 'normal',
    expires: null,
  },
  {
    id: 'maintenance-2026-04-21',
    type: 'alert',
    title: 'Scheduled Maintenance',
    body: 'Brief downtime Sunday 2am-4am UTC.',
    url: null,
    date: '2026-04-18T00:00:00Z',
    read: false,
    dismissed: false,
    priority: 'high',
    expires: null,
  },
  {
    id: 'docs-getting-started-updated',
    type: 'watch',
    title: 'Docs: Getting Started updated',
    body: 'The Quick Start page was rewritten with progressive-enhancement demos.',
    url: '/docs/quick-start/',
    date: '2026-04-20T16:40:00Z',
    read: false,
    dismissed: false,
    priority: 'normal',
    expires: null,
  },
];

/** @type {Map<string, {id: string, url: string, type: string, notify: string[], email: string|null, createdAt: string}>} */
const subscriptions = new Map();

/** @type {Array<{id: string, type: string, title: string, body: string, url: string, date: string}>} */
const feed = [
  {
    id: 'v3.0',
    type: 'update',
    title: 'v3.0 — Notification System',
    body: 'New notification panel and service layer.',
    url: '/changelog#v3.0',
    date: '2026-04-10',
  },
  {
    id: 'v2.4',
    type: 'update',
    title: 'v2.4 — VBStore migration',
    body: 'Every component now persists state through VBStore.',
    url: '/changelog#v2.4',
    date: '2026-04-15',
  },
];

/** @type {Map<string, Set<string>>} email → set of list ids */
const newsletterSubs = new Map();
const NEWSLETTER_LISTS = ['weekly-digest', 'release-notes', 'security-alerts'];

/** @type {Array<{id: string, to: string, template: string, data: object, queuedAt: string}>} */
const sentEmails = [];

// ── HTTP plumbing ───────────────────────────────────────────────────

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 * @param {Record<string, string>} [headers] - Defaults to the wildcard CORS
 *   headers; the mail endpoints pass their own.
 */
function send(res, status, body, headers = CORS_HEADERS) {
  const payload = body == null ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(payload),
    ...headers,
  });
  res.end(payload);
}

function err(res, status, code, message, headers = CORS_HEADERS) {
  send(res, status, { error: code, message, status }, headers);
}

const STATUS_PHRASE = {
  400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found', 413: 'Content Too Large',
  422: 'Unprocessable Content', 500: 'Internal Server Error',
};

/**
 * RFC 9457 problem details, the error format of the form endpoints. With
 * no problem type of its own, the title is the HTTP status phrase.
 */
function sendProblem(res, status, { detail, errors } = {}, headers = {}) {
  const payload = JSON.stringify({ type: 'about:blank', title: STATUS_PHRASE[status] ?? 'Error', status, detail, errors });
  res.writeHead(status, {
    'content-type': 'application/problem+json',
    'content-length': Buffer.byteLength(payload),
    ...headers,
  });
  res.end(payload);
}

const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Text that fits on one line: no control characters and no line breaks, Unicode ones included. */
const isSingleLine = (value) => !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value);

/** One email address, and nothing more: not a list, not a display name. */
function isAddress(value) {
  return typeof value === 'string' && value.length <= 254
    && isSingleLine(value) && !/[\u200b-\u200f\u2060\ufeff]/.test(value)
    && /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@,;:<>()[\]"\\]+$/.test(value);
}

function hostOf(value) {
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

/**
 * May this request post a contact form? A request from this origin, or
 * from no browser at all, may; one from another site only if its origin is
 * listed. This is the rule of functions/_lib/go/guard.js, written out here
 * because the stub is a single file.
 *
 * @param {import('node:http').IncomingMessage} req
 * @returns {{ allowed: boolean, cors: Record<string, string> }}
 */
function guard(req) {
  const site = req.headers['sec-fetch-site'];
  const origin = req.headers.origin;
  const listed = typeof origin === 'string' && ALLOWED_ORIGINS.has(origin);
  const cors = listed ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};

  if (site === 'same-origin' || site === 'none') return { allowed: true, cors: {} };
  if (site !== undefined) return { allowed: listed, cors };
  if (origin === undefined) return { allowed: true, cors: {} };
  const host = hostOf(origin);
  if (host !== null && host === req.headers.host) return { allowed: true, cors: {} };
  return { allowed: listed, cors };
}

/** The checks of functions/_lib/go/contact.js: at most one error per field. */
function validateContact(body) {
  const text = (value) => (typeof value === 'string' ? value : '');
  const count = (value) => [...value].length; // characters, not UTF-16 units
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

const sha256 = (text) => createHash('sha256').update(text).digest();

/** Does the request carry GO_EMAIL_SECRET as a bearer token? Never, while it is unset. */
function hasServerSecret(req) {
  const given = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1]?.trim();
  if (!SECRET_USABLE || !given) return false;
  return timingSafeEqual(sha256(given), sha256(EMAIL_SECRET));
}

/** Returned by readJson when the body is larger than the limit it was given. */
const TOO_LARGE = Symbol('too large');

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {number} [limit] - Bytes. The body is counted as it arrives, so a
 *   request that declares no length is held to the limit too. Past the
 *   limit the rest is read and dropped, never kept: answering before the
 *   client has finished sending would reset the connection.
 */
async function readJson(req, limit = Infinity) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) return TOO_LARGE;
  if (!chunks.length) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined; // signal parse failure
  }
}

// ── Routes ──────────────────────────────────────────────────────────

/** @type {Array<{method: string, pattern: RegExp, handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, params: Record<string, string>, url: URL) => Promise<void> | void}>} */
const routes = [];

function route(method, pattern, handler) {
  // Convert /go/notify/messages/:id → regex with named groups
  const regex = new RegExp(
    '^' + pattern.replace(/:([a-zA-Z_]+)/g, (_, name) => `(?<${name}>[^/]+)`) + '$'
  );
  routes.push({ method, pattern: regex, handler });
}

// /go/notify ─────────────────────────────────────────────────────────

route('GET', '/go/notify/messages', (_req, res, _params, url) => {
  const since = url.searchParams.get('since');
  const type = url.searchParams.get('type');
  const unreadOnly = url.searchParams.get('unread') === 'true';
  const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') ?? 50)));

  let items = notifications.filter(n => !n.dismissed);
  if (since) {
    const cutoff = Date.parse(since);
    if (!Number.isNaN(cutoff)) items = items.filter(n => Date.parse(n.date) > cutoff);
  }
  if (type) items = items.filter(n => n.type === type);
  if (unreadOnly) items = items.filter(n => !n.read);

  const total = notifications.filter(n => !n.dismissed).length;
  const unread = notifications.filter(n => !n.dismissed && !n.read).length;

  send(res, 200, { items: items.slice(0, limit), total, unread });
});

route('PATCH', '/go/notify/messages/:id', async (req, res, params) => {
  const body = await readJson(req);
  if (body === undefined) return err(res, 400, 'invalid_input', 'Body must be valid JSON');
  const n = notifications.find(x => x.id === params.id);
  if (!n) return err(res, 404, 'not_found', `Notification ${params.id} not found`);
  if (typeof body?.read === 'boolean') n.read = body.read;
  if (typeof body?.dismissed === 'boolean') n.dismissed = body.dismissed;
  send(res, 200, { id: n.id, read: n.read, dismissed: n.dismissed });
});

route('POST', '/go/notify/subscribe', async (req, res) => {
  const body = await readJson(req);
  if (body === undefined) return err(res, 400, 'invalid_input', 'Body must be valid JSON');
  if (!body?.url || !body?.type) {
    return err(res, 400, 'invalid_input', 'url and type are required');
  }
  const id = `sub_${randomUUID().slice(0, 8)}`;
  const sub = {
    id,
    url: body.url,
    type: body.type,
    notify: Array.isArray(body.notify) ? body.notify : ['panel'],
    email: typeof body.email === 'string' ? body.email : null,
    createdAt: new Date().toISOString(),
  };
  subscriptions.set(id, sub);
  send(res, 201, { id, status: 'active' });
});

route('DELETE', '/go/notify/subscribe/:id', (_req, res, params) => {
  if (!subscriptions.has(params.id)) {
    return err(res, 404, 'not_found', `Subscription ${params.id} not found`);
  }
  subscriptions.delete(params.id);
  send(res, 200, { status: 'removed' });
});

route('GET', '/go/notify/subscribe', (_req, res) => {
  send(res, 200, { subscriptions: [...subscriptions.values()] });
});

// /go/feed ───────────────────────────────────────────────────────────

route('GET', '/go/feed', (_req, res, _params, url) => {
  const since = url.searchParams.get('since');
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit') ?? 20)));
  let items = [...feed];
  if (since) {
    const cutoff = Date.parse(since);
    if (!Number.isNaN(cutoff)) items = items.filter(n => Date.parse(n.date) > cutoff);
  }
  send(res, 200, { items: items.slice(0, limit) });
});

// /go/newsletter ─────────────────────────────────────────────────────

route('POST', '/go/newsletter/subscribe', async (req, res) => {
  const body = await readJson(req);
  if (body === undefined) return err(res, 400, 'invalid_input', 'Body must be valid JSON');
  if (!body?.email || !Array.isArray(body?.lists)) {
    return err(res, 400, 'invalid_input', 'email (string) and lists (array) are required');
  }
  const set = newsletterSubs.get(body.email) ?? new Set();
  for (const list of body.lists) {
    if (NEWSLETTER_LISTS.includes(list)) set.add(list);
  }
  newsletterSubs.set(body.email, set);
  send(res, 201, { status: 'subscribed', lists: [...set] });
});

route('POST', '/go/newsletter/unsubscribe', async (req, res) => {
  const body = await readJson(req);
  if (body === undefined) return err(res, 400, 'invalid_input', 'Body must be valid JSON');
  if (!body?.email || !Array.isArray(body?.lists)) {
    return err(res, 400, 'invalid_input', 'email (string) and lists (array) are required');
  }
  const set = newsletterSubs.get(body.email) ?? new Set();
  for (const list of body.lists) set.delete(list);
  if (set.size === 0) newsletterSubs.delete(body.email);
  else newsletterSubs.set(body.email, set);
  send(res, 200, { status: 'unsubscribed', lists: body.lists });
});

route('GET', '/go/newsletter/preferences', (_req, res, _params, url) => {
  const email = url.searchParams.get('email');
  if (!email) return err(res, 400, 'invalid_input', 'email query param required');
  const set = newsletterSubs.get(email) ?? new Set();
  send(res, 200, { subscriptions: [...set], available: NEWSLETTER_LISTS });
});

// /go/contact ────────────────────────────────────────────────────────
// The endpoint a page calls. The recipient is CONTACT_TO; nothing in the
// request can change it.

route('POST', '/go/contact', async (req, res) => {
  const access = guard(req);
  if (!access.allowed) return sendProblem(res, 403, { detail: 'Requests from another site are not accepted.' });
  const { cors } = access;

  const body = await readJson(req, CONTACT_LIMITS.body);
  if (body === TOO_LARGE) return sendProblem(res, 413, { detail: 'The request is larger than 32 KB.' }, cors);
  if (!isPlainObject(body)) return sendProblem(res, 400, { detail: 'The body must be a JSON object.' }, cors);

  const checked = validateContact(body);
  if (checked.errors) {
    return sendProblem(res, 422, { detail: 'The message was not sent.', errors: checked.errors }, cors);
  }

  const id = `msg_${randomUUID().slice(0, 8)}`;
  sentEmails.push({ id, to: CONTACT_TO, template: 'contact-form', data: checked.data, queuedAt: new Date().toISOString() });
  // Echo to stdout so devs can see what their app would have sent
  console.log(`[contact] queued ${id} → ${CONTACT_TO}`);
  send(res, 202, { status: 'queued', id }, cors);
});

// /go/email ──────────────────────────────────────────────────────────
// The internal sender, for server code. No CORS headers: no page calls it.

route('POST', '/go/email', async (req, res) => {
  if (!hasServerSecret(req)) {
    return err(res, 401, 'unauthorized', 'A server secret is required', { 'WWW-Authenticate': 'Bearer' });
  }
  const body = await readJson(req);
  if (!isPlainObject(body)) return err(res, 400, 'invalid_input', 'Body must be a JSON object', {});
  if (!isAddress(body.to)) return err(res, 422, 'invalid_input', 'to must be one email address', {});
  if (!EMAIL_TEMPLATES.includes(body.template)) {
    return err(res, 422, 'invalid_input', 'template is not registered', {});
  }
  if (body.data != null && !isPlainObject(body.data)) {
    return err(res, 422, 'invalid_input', 'data must be an object', {});
  }

  const id = `msg_${randomUUID().slice(0, 8)}`;
  const record = {
    id,
    to: body.to,
    template: body.template,
    data: body.data ?? {},
    queuedAt: new Date().toISOString(),
  };
  sentEmails.push(record);
  // Echo to stdout so devs can see what their app would have sent
  console.log(`[email] queued ${id} → ${body.to} (template=${body.template})`);
  send(res, 202, { status: 'queued', id }, {});
});

// Inspector endpoints (dev convenience, not in the contract) ─────────

// No CORS header: this holds every recorded message, so it is for curl
// and the developer's own tools, not for a page on some other origin.
route('GET', '/go/__debug/state', (_req, res) => {
  send(res, 200, {
    notifications,
    subscriptions: [...subscriptions.values()],
    feed,
    newsletterSubs: Object.fromEntries([...newsletterSubs].map(([k, v]) => [k, [...v]])),
    sentEmails,
  }, {});
});

// ── Server ──────────────────────────────────────────────────────────

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);

  // CORS preflight. The contact form answers one for listed origins only,
  // and the internal mail sender answers none.
  if (req.method === 'OPTIONS') {
    const origin = req.headers.origin;
    if (url.pathname === '/go/contact') {
      if (typeof origin === 'string' && ALLOWED_ORIGINS.has(origin)) {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': origin,
          Vary: 'Origin',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        });
      } else {
        res.writeHead(403);
      }
    } else if (url.pathname === '/go/email') {
      res.writeHead(404);
    } else {
      res.writeHead(204, CORS_HEADERS);
    }
    res.end();
    return;
  }

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match = r.pattern.exec(url.pathname);
    if (!match) continue;
    try {
      await r.handler(req, res, match.groups ?? {}, url);
    } catch (e) {
      console.error('[handler error]', e);
      // The mail routes say nothing about a fault to other origins.
      if (url.pathname === '/go/contact' || url.pathname === '/go/email') {
        err(res, 500, 'internal', 'Internal error', {});
      } else {
        err(res, 500, 'internal', e instanceof Error ? e.message : String(e));
      }
    }
    return;
  }

  err(res, 404, 'not_found', `${req.method} ${url.pathname} has no handler`);
});

server.listen(PORT, () => {
  // The port actually bound: PORT=0 asks the system for a free one.
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const others = [...ALLOWED_ORIGINS].join(', ') || 'no other origin';
  const lines = [
    '',
    '🌬️  Vanilla Breeze /go/* dev stub',
    `    listening on http://localhost:${port}`,
    '',
    '    Endpoints:',
    '      GET    /go/notify/messages           list notifications',
    '      PATCH  /go/notify/messages/:id       mark read/dismissed',
    '      POST   /go/notify/subscribe          create page-watch subscription',
    '      DELETE /go/notify/subscribe/:id      remove subscription',
    '      GET    /go/notify/subscribe          list subscriptions',
    '      GET    /go/feed                      changelog feed (JSON)',
    '      POST   /go/newsletter/subscribe      add to lists',
    '      POST   /go/newsletter/unsubscribe    remove from lists',
    '      GET    /go/newsletter/preferences    email-keyed preferences',
    '      POST   /go/contact                   contact form, to the configured inbox',
    '      POST   /go/email                     queue templated email (server code, bearer secret)',
    '      GET    /go/__debug/state             dump in-memory state',
    '',
    '    Mail:',
    `      /go/contact records for ${CONTACT_TO}; accepts posts from this origin and ${others}`,
    `      /go/email ${SECRET_USABLE ? 'needs the GO_EMAIL_SECRET bearer token' : EMAIL_SECRET ? 'is closed: GO_EMAIL_SECRET is shorter than 16 characters' : 'is closed: set GO_EMAIL_SECRET to open it'}`,
    '',
    '    Wire it up:',
    `      VBService.configure({ baseUrl: 'http://localhost:${port}/go' });`,
    '',
  ];
  console.log(lines.join('\n'));
});

// Graceful shutdown so Ctrl+C exits cleanly without "address in use" on restart
for (const sig of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
  process.on(sig, () => {
    console.log(`\nReceived ${sig}, shutting down.`);
    server.close(() => process.exit(0));
  });
}
