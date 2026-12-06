/**
 * Reading a form and answering it: the server side of the form submission
 * contract (admin/specs/form-submission-v1.md, section 11).
 *
 * A handler built on these works with a form that has no script, with
 * fetch mode and with a JSON client, without knowing which one is calling:
 *
 *   const form = await readForm(request, { limit: 32768 });
 *   if (!form.ok) return refuse(request, form.status, form.detail);
 *   const errors = check(form.data);
 *   if (errors.length) return invalid(request, { errors });
 *   …store…
 *   return seeOther(request, '/thanks/');
 *
 * Everything here is on the Fetch API `Request` and `Response`, so it runs
 * in a Pages Function, a Worker and Node alike.
 */

import { problem } from './problem.js';

// ── Name paths (contract section 3) ──────────────────────────────────
// The same rules as src/lib/form-request.js, which must import nothing.
// The two are held together by tests/fixtures/form-contract/paths.json.

/** Most segments in a path, the first key included (F-N3). */
const MAX_SEGMENTS = 8;
/** An array index: 0 to 999, with no leading zero (F-N3). */
const INDEX = /^(0|[1-9]\d{0,2})$/;

/**
 * Split a field name into path segments (F-N1). null means: use the name
 * whole, as one literal key (F-N2, F-N3).
 *
 * @param {string} name
 * @returns {(string | number)[] | null}
 */
function parsePath(name) {
  const open = name.indexOf('[');
  if (open === -1) return [name];
  if (open === 0) return null; // starts with a bracket

  /** @type {(string | number)[]} */
  const segments = [name.slice(0, open)];
  let rest = name.slice(open);
  while (rest) {
    const match = /^\[([^[\]]*)\]/.exec(rest);
    if (!match) return null; // an unclosed bracket, or text after a closing one
    rest = rest.slice(match[0].length);
    const inner = match[1];
    if (inner === '') {
      if (rest) return null; // [] that is not last
      segments.push('');
    } else if (INDEX.test(inner)) {
      segments.push(Number(inner));
    } else if (/^[1-9]\d*$/.test(inner)) {
      return null; // an index over the limit: never a large allocation
    } else {
      segments.push(inner); // a key; digits with a leading zero are one too
    }
    if (segments.length > MAX_SEGMENTS) return null;
  }
  return segments;
}

/** Objects and lists made here to hold keys and indices. Anything else is a value. */
const CONTAINERS = new WeakSet();
/** Lists made here from two values for one place. */
const LISTS = new WeakSet();

/**
 * A new container for what the next segment needs: a list for an index or
 * an append, else an object. Objects have no prototype, so `__proto__` and
 * `constructor` are ordinary keys and no prototype can be reached (F-N4).
 * @param {string | number} next
 */
function container(next) {
  const made = typeof next === 'number' || next === '' ? [] : Object.create(null);
  CONTAINERS.add(made);
  return made;
}

/**
 * A second value for a place that has one (F-N5).
 * @param {any} existing
 * @param {unknown} value
 */
function merge(existing, value) {
  if (CONTAINERS.has(existing)) {
    if (Array.isArray(existing)) existing.push(value);
    else existing[''] = '' in existing ? merge(existing[''], value) : value;
    return existing;
  }
  if (LISTS.has(existing)) {
    existing.push(value);
    return existing;
  }
  const list = [existing, value];
  LISTS.add(list);
  return list;
}

/**
 * Put a value at path[at…] inside a holder. Returns the holder: the same
 * one, or the object that took a list's place when a key came under it.
 *
 * @param {any} holder
 * @param {(string | number)[]} path
 * @param {number} at
 * @param {unknown} value
 */
function place(holder, path, at, value) {
  const segment = path[at];

  // A key under a list turns the list into an object keyed by its indices (F-N5).
  if (Array.isArray(holder) && typeof segment === 'string' && segment !== '') {
    const object = container('key');
    holder.forEach((item, index) => { object[index] = item; });
    holder = object;
  }

  const key = Array.isArray(holder)
    ? (segment === '' ? holder.length : segment)
    : (segment === '' ? String(Object.keys(holder).length) : String(segment));
  const has = key in holder;

  if (at === path.length - 1) {
    holder[key] = has ? merge(holder[key], value) : value;
    return holder;
  }

  const next = path[at + 1];
  let child = holder[key];
  if (!has) {
    child = container(next);
  } else if (!CONTAINERS.has(child)) {
    // A container under a plain value: a list starts with that value, an
    // object keeps it under the empty key (F-N5).
    const plain = child;
    child = container(next);
    if (Array.isArray(child)) child.push(plain);
    else child[''] = plain;
  }
  holder[key] = place(child, path, at + 1, value);
  return holder;
}

/**
 * Build one structure from entries, by the name path rules (F-N1 to F-N5).
 * Every object in it has no prototype.
 *
 * @param {Iterable<[string, unknown]>} entries
 * @returns {Record<string, any>}
 */
export function toStructure(entries) {
  const root = container('key');
  for (const [name, value] of entries) place(root, parsePath(name) ?? [name], 0, value);
  return root;
}

// ── Reading (rule 1) ─────────────────────────────────────────────────

/** Methods whose data is in the body. Every other method's is in the query. */
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);
/** What a `_method` entry on a POST may ask for (F-Z1). */
const OVERRIDES = new Set(['put', 'patch', 'delete']);

/**
 * Read the request body, giving up as soon as it passes the limit: the
 * declared length is checked first, then what actually arrives.
 *
 * @param {{ headers: Headers, body: ReadableStream<Uint8Array> | null }} request
 * @param {number} limit - Bytes
 * @returns {Promise<Uint8Array<ArrayBuffer> | null>} null when the body is larger than the limit
 */
export async function readBody(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) return null;
  if (!request.body) return new Uint8Array(0);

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
  return bytes;
}

/**
 * Read a form, whichever way it was sent (F-Z1).
 *
 * urlencoded and multipart bodies are read as such when their content type
 * says so; a body of any other type is read as JSON. GET, HEAD and DELETE
 * carry their data in the query. Field names become one structure by the
 * name path rules, so `customer[email]=a` and `{"customer":{"email":"a"}}`
 * read the same. Values from a form are text; a file is a `File`.
 *
 * A POST with a `_method` of put, patch or delete is treated as that
 * method, and the entry is removed. On any other method `_method` is data
 * like any other and changes nothing (F-Z5).
 *
 * @param {{ method: string, url: string, headers: Headers, body: ReadableStream<Uint8Array> | null }} request
 * @param {{ limit?: number }} [options] - limit: most bytes of body to read (default 1 MB)
 * @returns {Promise<
 *   { ok: true, method: string, encoding: 'json' | 'urlencoded' | 'multipart' | 'query', data: Record<string, any> }
 *   | { ok: false, status: 400 | 413, detail: string }>}
 */
export async function readForm(request, { limit = 1048576 } = {}) {
  const method = request.method.toUpperCase();
  if (!BODY_METHODS.has(method)) {
    return { ok: true, method, encoding: 'query', data: toStructure(new URL(request.url).searchParams) };
  }

  const bytes = await readBody(request, limit);
  if (bytes === null) {
    return { ok: false, status: 413, detail: `The request is larger than ${Math.round(limit / 1024)} KB.` };
  }

  const type = request.headers.get('content-type') ?? '';
  /** @type {Record<string, any>} */
  let data;
  /** @type {'json' | 'urlencoded' | 'multipart'} */
  let encoding;

  if (/^\s*application\/x-www-form-urlencoded\b/i.test(type)) {
    encoding = 'urlencoded';
    data = toStructure(new URLSearchParams(new TextDecoder().decode(bytes)));
  } else if (/^\s*multipart\/form-data\b/i.test(type)) {
    encoding = 'multipart';
    let form;
    try {
      form = await new Response(bytes, { headers: { 'content-type': type } }).formData();
    } catch {
      return { ok: false, status: 400, detail: 'The body is not a valid multipart form.' };
    }
    // An empty file input sends a file with no name and no content: leave it out.
    data = toStructure([...form].filter(([, value]) => typeof value === 'string' || value.size > 0 || value.name !== ''));
  } else {
    encoding = 'json';
    let parsed;
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return { ok: false, status: 400, detail: 'The body is not valid JSON.' };
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, status: 400, detail: 'The body must be a JSON object.' };
    }
    data = parsed;
  }

  let effective = method;
  if (method === 'POST' && Object.hasOwn(data, '_method')) {
    const asked = Array.isArray(data._method) ? data._method[data._method.length - 1] : data._method;
    const name = typeof asked === 'string' ? asked.toLowerCase() : '';
    if (OVERRIDES.has(name)) {
      effective = name.toUpperCase();
      delete data._method;
    }
  }
  return { ok: true, method: effective, encoding, data };
}

// ── Answering (rules 3 and 4) ────────────────────────────────────────

/**
 * Does this client take an HTML page for an answer? A browser navigation
 * does, and so does fetch mode with data-response="html".
 * @param {{ headers: Headers }} request
 * @returns {boolean}
 */
export function acceptsHtml(request) {
  return /(^|[\s,])text\/html\b/i.test(request.headers.get('accept') ?? '');
}

/**
 * Is the browser navigating to the answer (a form with no script), as
 * opposed to a script reading it? Browsers say so in Sec-Fetch-Mode; for
 * one that does not send it, a client that accepts HTML is taken to be
 * navigating.
 * @param {{ headers: Headers }} request
 * @returns {boolean}
 */
export function isNavigation(request) {
  const mode = request.headers.get('sec-fetch-mode');
  return mode === null ? acceptsHtml(request) : mode.toLowerCase() === 'navigate';
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** @param {unknown} text */
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ESCAPES[/** @type {keyof typeof ESCAPES} */ (c)]);
}

/**
 * The page the request came from, when it is on this origin.
 * @param {{ url: string, headers: Headers }} request
 * @returns {string | null}
 */
function sameOriginReferer(request) {
  try {
    const referer = new URL(request.headers.get('referer') ?? '');
    return referer.origin === new URL(request.url).origin ? referer.href : null;
  } catch {
    return null;
  }
}

/**
 * A small complete page, for an endpoint that has no template: the title
 * as a heading, each message as a paragraph, `list` as a list. With `back`
 * (true, or the address of the form) it tells the reader how to return.
 * Every text is escaped.
 *
 * @param {number} status
 * @param {{ title: string, messages?: string[], list?: string[], back?: string | boolean | null }} content
 * @param {Record<string, string>} [headers]
 * @returns {Response}
 */
export function page(status, { title, messages = [], list = [], back = null }, headers = {}) {
  const parts = [
    `<h1>${escapeHtml(title)}</h1>`,
    ...messages.map((text) => `<p>${escapeHtml(text)}</p>`),
  ];
  if (list.length) parts.push(`<ul>\n${list.map((text) => `<li>${escapeHtml(text)}</li>`).join('\n')}\n</ul>`);
  if (back) {
    parts.push('<p>Use your browser&#39;s Back button to return to the form. It keeps what you entered.</p>');
    if (typeof back === 'string') parts.push(`<p><a href="${escapeHtml(back)}">Or open the form again, empty</a></p>`);
  }
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
</head>
<body>
<main>
${parts.join('\n')}
</main>
</body>
</html>
`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
}

/**
 * Answer a successful write (F-Z3): 303 for a navigation, which the
 * browser follows; 204 with Location for a script, which cannot see a
 * redirect without following it and so is told where to go.
 *
 * @param {{ headers: Headers }} request
 * @param {string} url
 * @param {Record<string, string>} [headers]
 * @returns {Response}
 */
export function seeOther(request, url, headers = {}) {
  return new Response(null, { status: isNavigation(request) ? 303 : 204, headers: { ...headers, location: url } });
}

/**
 * Answer invalid data (F-Z4), always with 422:
 *  - with `render`, to a client that accepts HTML: the page it returns,
 *    which is the form again with its errors;
 *  - to a navigation, with no `render`: a generated page that lists the
 *    errors and says how to go back;
 *  - to any other client: RFC 9457 problem JSON.
 *
 * @param {{ url: string, headers: Headers }} request
 * @param {{ detail?: string, errors: { detail: string, pointer?: string }[] }} problemBody
 * @param {{ render?: (problem: { detail?: string, errors: { detail: string, pointer?: string }[] }) => string, headers?: Record<string, string> }} [options]
 * @returns {Response}
 */
export function invalid(request, problemBody, { render, headers = {} } = {}) {
  if (render && acceptsHtml(request)) {
    return new Response(render(problemBody), { status: 422, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
  }
  if (isNavigation(request)) {
    return page(422, {
      title: 'There is a problem',
      messages: problemBody.detail ? [problemBody.detail] : [],
      list: problemBody.errors.map((error) => error.detail),
      back: sameOriginReferer(request) ?? true,
    }, headers);
  }
  return problem(422, { detail: problemBody.detail, errors: /** @type {any} */ (problemBody.errors), headers });
}

/**
 * Refuse a request for a reason that is not about its fields (closed, too
 * large, from another site): a page for a navigation, problem JSON for
 * any other client.
 *
 * @param {{ url: string, headers: Headers }} request
 * @param {number} status
 * @param {string} detail
 * @param {Record<string, string>} [headers]
 * @returns {Response}
 */
export function refuse(request, status, detail, headers = {}) {
  if (isNavigation(request)) {
    return page(status, { title: 'There is a problem', messages: [detail], back: sameOriginReferer(request) ?? true }, headers);
  }
  return problem(status, { detail, headers });
}
