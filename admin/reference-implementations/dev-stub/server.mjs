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
 * CORS is wide open (Access-Control-Allow-Origin: *) on the two lists
 * anyone may read (GET /go/notify/messages, GET /go/feed) and on
 * GET /go/notify/subscribe. Dev-only.
 *
 * Everything that changes something, or holds a visitor's data, follows
 * the real contract instead: it accepts a request from this origin or one
 * in GO_ALLOWED_ORIGINS (default: https://vb.test, so a page served there
 * can reach this stub at http://localhost:3010), and refuses any other
 * site.
 *   POST /go/contact  the one a page calls. It records a message for
 *                     CONTACT_TO whatever the request says.
 *   POST /go/newsletter/subscribe, /unsubscribe; GET …/preferences
 *   PATCH /go/notify/messages/:id; POST, DELETE /go/notify/subscribe
 *   POST /go/email    for server code. It needs
 *                     `Authorization: Bearer <GO_EMAIL_SECRET>` and answers
 *                     401 to everyone while that variable is unset.
 *
 * The contact and newsletter routes answer a form however it was sent
 * (urlencoded, multipart or JSON), as the form submission contract asks: a
 * form with no script is sent to CONTACT_DONE_URL or NEWSLETTER_DONE_URL (a
 * path on your site) or shown a small page, and a script gets JSON. The
 * stub reads flat field names only; the kits read nested ones too.
 */

import { createServer } from 'node:http';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 3010);

/** The inbox /go/contact sends to. A real backend has no default: unset means closed. */
const CONTACT_TO = (process.env.CONTACT_TO ?? '').trim() || 'dev-inbox@example.test';
/**
 * Origins, other than this server's own, that may use the first-party
 * routes. Each entry is reduced to its origin; "null" and anything that is
 * not a URL list nothing.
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

/**
 * A page of your site to send a visitor to after a form posted without
 * script has been taken: a path that starts with one "/". Anything else is
 * not used, because it could send the visitor to another site. A header
 * holds bytes, not text, so a character outside ASCII is written as its
 * UTF-8 escapes: /感謝/ is sent as /%E6%84%9F%E8%AC%9D/.
 * @param {string} name - The environment variable
 */
function donePath(name) {
  const value = (process.env[name] ?? '').trim();
  if (value === '') return null;
  if (/^\/(?![/\\])[^\s\\\u0000-\u001f\u007f]*$/.test(value)) {
    try {
      return value.replace(/[^\u0000-\u007f]+/g, (run) => encodeURIComponent(run));
    } catch {
      // Half of a surrogate pair: not text, so not an address.
    }
  }
  console.error(`[go] ${name} is not a path on this site (it must start with one "/"), so it is not used.`);
  return null;
}
const CONTACT_DONE_URL = donePath('CONTACT_DONE_URL');
const NEWSLETTER_DONE_URL = donePath('NEWSLETTER_DONE_URL');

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
  400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 413: 'Content Too Large',
  422: 'Unprocessable Content', 500: 'Internal Server Error', 503: 'Service Unavailable',
};

// ── Answering a form (form submission contract, server rules 3 and 4) ──
// The rules of functions/_lib/go/form.js, written out here because the
// stub is a single file.

/** Does this client take an HTML page for an answer? */
const acceptsHtml = (req) => /(^|[\s,])text\/html\b/i.test(req.headers.accept ?? '');

/**
 * Is the browser navigating to the answer (a form with no script), or is a
 * script reading it? Sec-Fetch-Mode says; without it, Accept does.
 */
function isNavigation(req) {
  const mode = req.headers['sec-fetch-mode'];
  if (typeof mode === 'string') return mode.toLowerCase() === 'navigate';
  return acceptsHtml(req) && !/application\/([\w.-]+\+)?json\b/i.test(req.headers.accept ?? '');
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * The page a form was posted from, when it is one of this site's own: the
 * address a page that reports errors links back to. Another site's address
 * is never put on a page.
 */
function sameOriginReferer(req) {
  try {
    const referer = new URL(req.headers.referer ?? '');
    return referer.origin === `http://${req.headers.host}` ? referer.href : null;
  } catch {
    return null;
  }
}

/**
 * A small complete page, for an endpoint that has none of its own. With
 * `back` it says how to return to the form; when `back` is an address, it
 * links there too. With `onward` (an address) a page that confirms links
 * there, so that it is not a dead end.
 */
function sendPage(res, status, { title, messages = [], list = [], back = false, onward = null }, headers = {}) {
  const parts = [`<h1>${escapeHtml(title)}</h1>`, ...messages.map((text) => `<p>${escapeHtml(text)}</p>`)];
  if (list.length) parts.push(`<ul>\n${list.map((text) => `<li>${escapeHtml(text)}</li>`).join('\n')}\n</ul>`);
  if (back) {
    parts.push('<p>Use your browser&#39;s Back button to return to the form. It keeps most of what you entered; a password or a chosen file may have to be entered again.</p>');
    if (typeof back === 'string') parts.push(`<p><a href="${escapeHtml(back)}">Or open the form again, empty</a></p>`);
  }
  if (onward) parts.push(`<p><a href="${escapeHtml(onward)}">Return to the page you were on</a></p>`);
  const payload = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n</head>\n<body>\n<main>\n${parts.join('\n')}\n</main>\n</body>\n</html>\n`;
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'content-length': Buffer.byteLength(payload), ...headers });
  res.end(payload);
}

/** After a write: 303 for a navigation, 204 with Location for a script. */
function sendSeeOther(req, res, location, headers = {}) {
  res.writeHead(isNavigation(req) ? 303 : 204, { ...headers, location });
  res.end();
}

/** Invalid data, always 422: a page for a navigation, problem JSON for a script. */
function sendInvalid(req, res, { detail, errors }, headers = {}) {
  if (isNavigation(req)) {
    return sendPage(res, 422, { title: 'There is a problem', messages: [detail], list: errors.map((error) => error.detail), back: sameOriginReferer(req) ?? true }, headers);
  }
  return sendProblem(res, 422, { detail, errors }, headers);
}

/** A refusal that is not about the fields: a page for a navigation, problem JSON otherwise. */
function refuse(req, res, status, detail, headers = {}) {
  // A 405 says which method the address does take.
  const sent = status === 405 ? { ...headers, Allow: 'POST' } : headers;
  if (isNavigation(req)) return sendPage(res, status, { title: 'There is a problem', messages: [detail], back: sameOriginReferer(req) ?? true }, sent);
  return sendProblem(res, status, { detail }, sent);
}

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
 * May this request change something? A safe one always may. An unsafe one
 * from this origin, or from no browser at all, may; one from another site
 * only if its origin is listed. A listed origin is named in the answer, so
 * its page can read it; no other origin is. This is the rule of
 * functions/_lib/go/guard.js, written out here because the stub is a
 * single file.
 *
 * @param {import('node:http').IncomingMessage} req
 * @returns {{ allowed: boolean, cors: Record<string, string> }}
 */
function guard(req) {
  const site = req.headers['sec-fetch-site'];
  const origin = req.headers.origin;
  const listed = typeof origin === 'string' && ALLOWED_ORIGINS.has(origin);
  const cors = listed ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};

  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? '')) return { allowed: true, cors: site === 'same-origin' ? {} : cors };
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

/**
 * Read a form, whichever way it was sent: urlencoded and multipart when
 * the content type says so, JSON otherwise. The fields come back as one
 * flat object with no prototype; a name sent twice, or ending in `[]`, is
 * a list. (The kits' readForm also builds nested names such as
 * `customer[email]`; the stub's routes have none.)
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {number} limit - Bytes
 * @returns {Promise<{ ok: true, data: Record<string, any> } | { ok: false, status: number, detail: string }>}
 */
async function readForm(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) return { ok: false, status: 413, detail: `The request is larger than ${Math.round(limit / 1024)} KB.` };
  const bytes = Buffer.concat(chunks);
  const type = req.headers['content-type'] ?? '';

  /** @param {Iterable<[string, unknown]>} entries */
  const flat = (entries) => {
    const data = Object.create(null);
    for (const [raw, value] of entries) {
      if (typeof value !== 'string') continue; // a file: the stub keeps none
      const list = raw.endsWith('[]');
      const name = list ? raw.slice(0, -2) : raw;
      if (name in data) data[name] = [].concat(data[name], value);
      else data[name] = list ? [value] : value;
    }
    return data;
  };

  // Every form route here takes a POST and nothing else. A POST that asks
  // to be read as a PUT, a PATCH or a DELETE (`_method`) is none of them.
  const asPosted = (data) => {
    const asked = Array.isArray(data._method) ? data._method[data._method.length - 1] : data._method;
    return typeof asked === 'string' && ['put', 'patch', 'delete'].includes(asked.toLowerCase())
      ? { ok: false, status: 405, detail: 'This address takes a POST.' }
      : { ok: true, data };
  };

  if (/^\s*application\/x-www-form-urlencoded\b/i.test(type)) {
    return asPosted(flat(new URLSearchParams(bytes.toString('utf8'))));
  }
  if (/^\s*multipart\/form-data\b/i.test(type)) {
    try {
      return asPosted(flat(await new Response(bytes, { headers: { 'content-type': type } }).formData()));
    } catch {
      return { ok: false, status: 400, detail: 'The body is not a valid multipart form.' };
    }
  }
  try {
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (!isPlainObject(parsed)) return { ok: false, status: 400, detail: 'The body must be a JSON object.' };
    return asPosted(parsed);
  } catch {
    // A body of another type, or of none, was read as JSON; its sender may
    // have meant a form (enctype="text/plain"), so the answer names both.
    const saysJson = /^\s*application\/([\w.-]+\+)?json\b/i.test(type);
    return { ok: false, status: 400, detail: saysJson ? 'The body is not valid JSON.' : 'The body is neither a form nor valid JSON.' };
  }
}

/** The email and the lists of a subscription form, or what is wrong with them. */
function readSubscription(data, offered) {
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  const named = Array.isArray(data.lists) ? data.lists : [data.lists];
  const asked = [...new Set(named.filter((id) => typeof id === 'string' && id.trim() !== '').map((id) => id.trim()))];
  const lists = offered ? asked.filter((id) => offered.includes(id)) : asked;
  const errors = [];
  if (!isAddress(email)) errors.push({ detail: 'Enter an email address like name@example.com.', pointer: '#/email' });
  if (lists.length === 0) errors.push({ detail: 'Choose at least one list.', pointer: '#/lists' });
  return errors.length ? { errors } : { email: email.toLowerCase(), lists };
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

/**
 * The routes that change something are first party. Returns the headers
 * for the answer (the caller's origin when it is listed, else none), or
 * null after refusing a request from another site.
 */
function firstParty(req, res) {
  const access = guard(req);
  if (access.allowed) return access.cors;
  err(res, 403, 'forbidden', 'Requests from another site are not accepted.', {});
  return null;
}

route('PATCH', '/go/notify/messages/:id', async (req, res, params) => {
  const cors = firstParty(req, res);
  if (!cors) return;
  const body = await readJson(req);
  if (body === undefined) return err(res, 400, 'invalid_input', 'Body must be valid JSON', cors);
  const n = notifications.find(x => x.id === params.id);
  if (!n) return err(res, 404, 'not_found', `Notification ${params.id} not found`, cors);
  if (typeof body?.read === 'boolean') n.read = body.read;
  if (typeof body?.dismissed === 'boolean') n.dismissed = body.dismissed;
  send(res, 200, { id: n.id, read: n.read, dismissed: n.dismissed }, cors);
});

route('POST', '/go/notify/subscribe', async (req, res) => {
  const cors = firstParty(req, res);
  if (!cors) return;
  const body = await readJson(req);
  if (body === undefined) return err(res, 400, 'invalid_input', 'Body must be valid JSON', cors);
  if (!body?.url || !body?.type) {
    return err(res, 400, 'invalid_input', 'url and type are required', cors);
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
  send(res, 201, { id, status: 'active' }, cors);
});

route('DELETE', '/go/notify/subscribe/:id', (req, res, params) => {
  const cors = firstParty(req, res);
  if (!cors) return;
  if (!subscriptions.has(params.id)) {
    return err(res, 404, 'not_found', `Subscription ${params.id} not found`, cors);
  }
  subscriptions.delete(params.id);
  send(res, 200, { status: 'removed' }, cors);
});

// The list is for every origin, so it holds what the contract shows and no
// more: the address given with a subscription stays here.
route('GET', '/go/notify/subscribe', (_req, res) => {
  send(res, 200, { subscriptions: [...subscriptions.values()].map(({ id, url, type, notify, createdAt }) => ({ id, url, type, notify, createdAt })) });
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

// A subscription is a visitor's data: these routes are first party, and no
// answer of theirs is for every origin. They take a form however it was
// sent, and say what is wrong with it as a problem.

/**
 * The shared course of the two POST routes.
 * @param {{ offered: string[] | null, refusal: string, title: string, message: string, change: (email: string, lists: string[]) => [number, unknown] }} route
 */
async function answerSubscription(req, res, { offered, refusal, title, message, change }) {
  const access = guard(req);
  if (!access.allowed) return refuse(req, res, 403, 'Requests from another site are not accepted.');
  const { cors } = access;

  const form = await readForm(req, CONTACT_LIMITS.body);
  if (!form.ok) return refuse(req, res, form.status, form.detail, cors);

  const read = readSubscription(form.data, offered);
  if (read.errors) return sendInvalid(req, res, { detail: refusal, errors: read.errors }, cors);

  const [status, body] = change(read.email, read.lists);
  if (!acceptsHtml(req)) return send(res, status, body, cors);
  if (NEWSLETTER_DONE_URL) return sendSeeOther(req, res, NEWSLETTER_DONE_URL, cors);
  return sendPage(res, 200, { title, messages: [message], onward: sameOriginReferer(req) }, cors);
}

route('POST', '/go/newsletter/subscribe', (req, res) => answerSubscription(req, res, {
  offered: NEWSLETTER_LISTS,
  refusal: 'You were not subscribed.',
  title: 'You are subscribed',
  message: 'Thank you. You will hear from us.',
  change: (email, lists) => {
    const set = newsletterSubs.get(email) ?? new Set();
    for (const list of lists) set.add(list);
    newsletterSubs.set(email, set);
    return [201, { status: 'subscribed', lists: [...set] }];
  },
}));

route('POST', '/go/newsletter/unsubscribe', (req, res) => answerSubscription(req, res, {
  offered: null,
  refusal: 'Nothing was changed.',
  title: 'You are unsubscribed',
  message: 'You will not hear from us on those lists again.',
  change: (email, lists) => {
    const set = newsletterSubs.get(email) ?? new Set();
    for (const list of lists) set.delete(list);
    if (set.size === 0) newsletterSubs.delete(email);
    else newsletterSubs.set(email, set);
    return [200, { status: 'unsubscribed', lists }];
  },
}));

route('GET', '/go/newsletter/preferences', (req, res, _params, url) => {
  const { cors } = guard(req);
  const email = url.searchParams.get('email');
  if (!email) return err(res, 400, 'invalid_input', 'email query param required', cors);
  const set = newsletterSubs.get(email.toLowerCase()) ?? new Set();
  send(res, 200, { subscriptions: [...set], available: NEWSLETTER_LISTS }, cors);
});

// /go/contact ────────────────────────────────────────────────────────
// The endpoint a page calls. The recipient is CONTACT_TO; nothing in the
// request can change it.

route('POST', '/go/contact', async (req, res) => {
  const access = guard(req);
  if (!access.allowed) return refuse(req, res, 403, 'Requests from another site are not accepted.');
  const { cors } = access;

  const form = await readForm(req, CONTACT_LIMITS.body);
  if (!form.ok) return refuse(req, res, form.status, form.detail, cors);

  const checked = validateContact(form.data);
  if (checked.errors) return sendInvalid(req, res, { detail: 'The message was not sent.', errors: checked.errors }, cors);

  const id = `msg_${randomUUID().slice(0, 8)}`;
  sentEmails.push({ id, to: CONTACT_TO, template: 'contact-form', data: checked.data, queuedAt: new Date().toISOString() });
  // Echo to stdout so devs can see what their app would have sent
  console.log(`[contact] queued ${id} → ${CONTACT_TO}`);

  if (!acceptsHtml(req)) return send(res, 202, { status: 'queued', id }, cors);
  if (CONTACT_DONE_URL) return sendSeeOther(req, res, CONTACT_DONE_URL, cors);
  return sendPage(res, 200, { title: 'Message sent', messages: ['Thank you. We have your message.'], onward: sameOriginReferer(req) }, cors);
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

/**
 * The routes that are not for every origin, with the methods a preflight
 * from a listed origin is told about.
 *
 * A third entry names the methods of that path which are for every origin
 * all the same: the list of subscriptions is, creating one is not, and a
 * preflight is answered by the method it asks about.
 * @type {[RegExp, string, string?][]}
 */
const FIRST_PARTY = [
  [/^\/go\/contact$/, 'POST, OPTIONS'],
  [/^\/go\/newsletter\/(subscribe|unsubscribe)$/, 'POST, OPTIONS'],
  [/^\/go\/newsletter\/preferences$/, 'GET, OPTIONS'],
  [/^\/go\/notify\/messages\/[^/]+$/, 'PATCH, OPTIONS'],
  [/^\/go\/notify\/subscribe$/, 'GET, POST, OPTIONS', 'GET'],
  [/^\/go\/notify\/subscribe\/[^/]+$/, 'DELETE, OPTIONS'],
];

/** A header name, as HTTP defines one. */
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * The request headers a preflight is told it may send: the two a service
 * client always may, and the ones it asks about (a site configures headers
 * for its service client, and a form may promote one with data-header). A
 * page that gets an answer here at all is one that may call the route, so
 * it may send what it asks to send. Only what can be a header name is
 * repeated.
 * @param {string | string[] | undefined} requested - Access-Control-Request-Headers
 */
function allowedHeaders(requested) {
  const names = new Map([['content-type', 'Content-Type'], ['authorization', 'Authorization']]);
  for (const name of String(requested ?? '').split(',').map((part) => part.trim())) {
    if (HEADER_NAME.test(name) && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return [...names.values()].join(', ');
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);

  // CORS preflight. The first-party routes answer one for listed origins
  // only, the internal mail sender answers none, and the lists anyone may
  // read answer everyone.
  if (req.method === 'OPTIONS') {
    const origin = req.headers.origin;
    const [, methods, open = ''] = FIRST_PARTY.find(([pattern]) => pattern.test(url.pathname)) ?? [];
    const asked = String(req.headers['access-control-request-method'] ?? '').trim().toUpperCase();
    if (methods && asked !== '' && open.split(',').some((method) => method.trim().toUpperCase() === asked)) {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': `${open}, OPTIONS`,
        'Access-Control-Allow-Headers': allowedHeaders(req.headers['access-control-request-headers']),
      });
    } else if (methods) {
      if (typeof origin === 'string' && ALLOWED_ORIGINS.has(origin)) {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': origin,
          Vary: 'Origin',
          'Access-Control-Allow-Methods': methods,
          'Access-Control-Allow-Headers': allowedHeaders(req.headers['access-control-request-headers']),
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
      // The first-party routes say nothing about a fault to other origins.
      if (url.pathname === '/go/email' || FIRST_PARTY.some(([pattern]) => pattern.test(url.pathname))) {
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
    `      /go/contact records for ${CONTACT_TO}`,
    `      /go/contact, /go/newsletter and the notify routes that change something accept this origin and ${others}`,
    `      a form posted without script is sent to ${CONTACT_DONE_URL ?? 'a small page (set CONTACT_DONE_URL)'} and ${NEWSLETTER_DONE_URL ?? 'a small page (set NEWSLETTER_DONE_URL)'}`,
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
