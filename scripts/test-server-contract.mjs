/**
 * Contract routes for the Playwright suite: an endpoint that follows the
 * form submission contract (admin/specs/form-submission-v1.md, section
 * 11), and one that answers whatever a test asks for.
 *
 * The contract routes are built on functions/_lib/go/form.js, the helper
 * the deployed endpoints use, so a form test meets the same reading and
 * answering code as a real form. Each route answers any method.
 *
 *   /__form/answer?status=&type=&body=&h.NAME=VALUE
 *       Answers exactly that. Defaults: 200, text/plain, an empty body.
 *   /__form/contract/echo?case=ID
 *       Reads the form and remembers { method, sent, encoding, data,
 *       headers } under ID: the method after `_method`, the method that
 *       was on the wire, a file as { "file": name }, header names in lower
 *       case. Then it answers as a server does after
 *       a write: 303 to /__form/landed for a navigation, 204 with Location
 *       for a script that accepts HTML, the record as JSON for any other
 *       client.
 *   /__form/contract/received?case=ID
 *       The record as JSON, or 404.
 *   /__form/contract/invalid?case=ID
 *       Remembers, then answers 422 with two field errors: a generated
 *       page for a navigation, problem JSON for any other client.
 *   /__form/contract/form
 *       A page with a profile form that posts to rerender.
 *   /__form/contract/rerender
 *       With no name: 422 and the same page with the error rendered and
 *       the values that were sent, as a server written for no script does.
 *       Otherwise as echo answers.
 *
 * The case id is read from the query, and failing that from a field named
 * `case`: the entries of a GET or DELETE form take the place of the
 * address's own query, so such a form carries the id as a hidden field.
 */

import { readForm, acceptsHtml, seeOther, invalid, refuse } from '../functions/_lib/go/form.js';

/** What each case sent, as JSON text. The oldest goes first when there are too many. */
const RECORDS = new Map();
const MOST_RECORDS = 500;

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** @param {string} text */
const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => ESCAPES[/** @type {keyof typeof ESCAPES} */ (c)]);

/** @param {string} body */
const json = (body) => new Response(body, { headers: { 'content-type': 'application/json' } });

/**
 * Keep what a request said, under its case id.
 *
 * @param {Request} request
 * @param {URL} url
 * @param {{ method: string, encoding: string, data: Record<string, any> }} read - From readForm
 * @returns {string} The record, as JSON text
 */
function remember(request, url, read) {
  const record = JSON.stringify(
    { method: read.method, sent: request.method, encoding: read.encoding, data: read.data, headers: Object.fromEntries(request.headers) },
    (key, value) => (value instanceof File ? { file: value.name } : value),
  );
  const id = url.searchParams.get('case') ?? (typeof read.data.case === 'string' ? read.data.case : null);
  if (id !== null) {
    RECORDS.delete(id);
    RECORDS.set(id, record);
    if (RECORDS.size > MOST_RECORDS) RECORDS.delete(RECORDS.keys().next().value);
  }
  return record;
}

/** The errors of /__form/contract/invalid: one field in a <form-field>, one nested name. */
const INVALID = {
  detail: 'Not saved.',
  errors: [
    { detail: 'Enter your name.', pointer: '#/name' },
    { detail: 'Enter an email address like name@example.com.', pointer: '#/customer/email' },
  ],
};

/**
 * The profile page. With `error` it is the page a server sends back for an
 * invalid post, written with the markup the client produces: data-invalid
 * on the <form-field>, aria-invalid and aria-describedby on the control,
 * the message in the error output, and the summary filled and not hidden.
 * No field is required: the server does the refusing.
 *
 * @param {{ name?: string, email?: string, error?: string }} [state]
 */
function profilePage({ name = '', email = '', error = '' } = {}) {
  const summary = error
    ? `<section data-form-summary role="alert" tabindex="-1">
    <h2 data-summary-heading>Please fix 1 error:</h2>
    <ul data-summary-list><li><a href="#name">Name: ${escapeHtml(error)}</a></li></ul>
  </section>`
    : `<section data-form-summary role="alert" tabindex="-1" hidden>
    <h2 data-summary-heading></h2>
    <ul data-summary-list></ul>
  </section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Profile</title>
<link rel="stylesheet" href="/src/main.css">
<script type="module" src="/src/main.js"></script>
</head><body><main>
<h1>Profile</h1>
<form id="profile" action="/__form/contract/rerender" method="post" enctype="multipart/form-data" data-validate data-submit="fetch">
  ${summary}
  <form-field${error ? ' data-invalid' : ''}>
    <label for="name">Name</label>
    <input id="name" name="name" value="${escapeHtml(name)}"${error ? ' aria-invalid="true" aria-describedby="name-error"' : ''}>
    <output id="name-error" class="error" for="name" aria-live="polite">${escapeHtml(error)}</output>
  </form-field>
  <form-field>
    <label for="email">Email</label>
    <input id="email" name="customer[email]" type="email" value="${escapeHtml(email)}">
    <output id="email-error" class="error" for="email" aria-live="polite"></output>
  </form-field>
  <label for="doc">Document</label>
  <input id="doc" name="doc" type="file">
  <button type="submit" id="go">Save</button>
</form>
</main></body></html>`;
}

/** @param {unknown} value */
const text = (value) => (typeof value === 'string' ? value : '');

/** @type {[string, (request: Request, url: URL) => Response | Promise<Response>][]} */
const ROUTE_LIST = [
  ['/__form/contract/echo', async (request, url) => {
    const read = await readForm(request);
    if (!read.ok) return refuse(request, read.status, read.detail);
    const record = remember(request, url, read);
    return acceptsHtml(request) ? seeOther(request, '/__form/landed') : json(record);
  }],

  ['/__form/contract/received', (request, url) => {
    const id = url.searchParams.get('case') ?? '';
    const record = RECORDS.get(id);
    return record === undefined
      ? new Response(`Nothing was received for case ${id}`, { status: 404, headers: { 'content-type': 'text/plain' } })
      : json(record);
  }],

  ['/__form/contract/invalid', async (request, url) => {
    const read = await readForm(request);
    if (!read.ok) return refuse(request, read.status, read.detail);
    remember(request, url, read);
    return invalid(request, INVALID);
  }],

  ['/__form/contract/form', () => new Response(profilePage(), { headers: { 'content-type': 'text/html; charset=utf-8' } })],

  ['/__form/contract/rerender', async (request) => {
    const read = await readForm(request);
    if (!read.ok) return refuse(request, read.status, read.detail);
    const name = text(read.data.name);
    if (name.trim() !== '') return seeOther(request, '/__form/landed');
    const error = 'Enter your name.';
    return invalid(request, { detail: 'Not saved.', errors: [{ detail: error, pointer: '#/name' }] }, {
      render: () => profilePage({ name, email: text(read.data.customer?.email), error }),
    });
  }],
];
const ROUTES = new Map(ROUTE_LIST);

/**
 * The Node request as a Fetch API Request: the whole body in a buffer, the
 * same method and headers, on the host the client used, so a same-origin
 * Referer is seen as one.
 *
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<Request>}
 */
async function toRequest(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const method = req.method ?? 'GET';
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    for (const item of [value].flat()) if (item !== undefined) headers.append(name, item);
  }
  return new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks),
  });
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {Response} response
 */
async function writeResponse(res, response) {
  const body = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, { 'cache-control': 'no-store', ...Object.fromEntries(response.headers) });
  res.end(body);
}

/**
 * /__form/answer: the status, type, body and headers the query names.
 *
 * @param {import('node:http').ServerResponse} res
 * @param {URL} url
 */
function answer(res, url) {
  const asked = Number(url.searchParams.get('status') ?? 200);
  res.setHeader('content-type', url.searchParams.get('type') ?? 'text/plain');
  res.setHeader('cache-control', 'no-store');
  for (const [name, value] of url.searchParams) {
    if (name.startsWith('h.') && name.length > 2) res.setHeader(name.slice(2), value);
  }
  res.writeHead(Number.isInteger(asked) && asked >= 200 && asked <= 599 ? asked : 200);
  // Node sends no body with a status that has none (204, 304).
  res.end(url.searchParams.get('body') ?? '');
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {unknown} error
 */
function fail(res, error) {
  if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
  res.end(`The test server could not answer: ${error instanceof Error ? error.message : String(error)}`);
}

/**
 * Answer a request to /__form/answer or /__form/contract/*.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {URL} url - The request's address
 * @returns {boolean} true when the path is one of these routes
 */
export function handleContractRoute(req, res, url) {
  if (url.pathname === '/__form/answer') {
    req.resume(); // the body is not used
    try {
      answer(res, url);
    } catch (error) {
      fail(res, error); // a header name or value that cannot be sent
    }
    return true;
  }

  const route = ROUTES.get(url.pathname);
  if (!route) return false;
  toRequest(req)
    .then((request) => route(request, url))
    .then((response) => writeResponse(res, response))
    .catch((error) => fail(res, error));
  return true;
}
