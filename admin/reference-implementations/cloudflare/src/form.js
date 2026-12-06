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

  // An index past the end of a list leaves places empty before it. A
  // request may leave only so many, all told: a name is a few bytes and
  // each of its indices could otherwise cost a thousand places.
  if (Array.isArray(holder) && typeof key === 'number' && key > holder.length) {
    gapsLeft -= key - holder.length;
    if (gapsLeft < 0) throw new RangeError(TOO_SPARSE);
  }

  if (at === path.length - 1) {
    holder[key] = has ? merge(holder[key], value) : value;
    return holder;
  }

  const next = path[at + 1];
  const wantsList = typeof next === 'number' || next === '';
  let child = holder[key];
  if (!has) {
    child = container(next);
  } else if (LISTS.has(child) && wantsList) {
    // Two values made a list of this place already: it is the list the
    // name now appends to, whichever came first (F-N5).
    CONTAINERS.add(child);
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

/** Most places one structure may leave empty in its lists (F-N3). */
const MAX_GAPS = 10000;
const TOO_SPARSE = 'The field names leave too many gaps in their lists.';
/** What is left of MAX_GAPS while toStructure() runs. It runs to the end without yielding. */
let gapsLeft = Infinity;

/**
 * Build one structure from entries, by the name path rules (F-N1 to F-N5).
 * Every object in it has no prototype. A name that is not a path, or is
 * empty, is one key of the root as it stands.
 *
 * An index past the end of a list fills the places before it with null,
 * as the rules ask, so a hostile request could name far more places than
 * it sends bytes. One structure may leave 10,000 places empty in all;
 * past that this throws a RangeError, and readForm() answers 400.
 *
 * @param {Iterable<[string, unknown]>} entries
 * @returns {Record<string, any>}
 */
export function toStructure(entries) {
  const root = container('key');
  gapsLeft = MAX_GAPS;
  try {
    for (const [name, value] of entries) {
      const path = name === '' ? null : parsePath(name);
      if (path === null) root[name] = name in root ? merge(root[name], value) : value;
      else place(root, path, 0, value);
    }
  } finally {
    gapsLeft = Infinity;
  }
  return root;
}

// ── Reading (rule 1) ─────────────────────────────────────────────────

/** Methods whose data is in the body. Every other method's is in the query. */
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);
/** What a `_method` entry on a POST may ask for (F-Z1). */
const OVERRIDES = new Set(['put', 'patch', 'delete']);

/**
 * The entries of a form or a query as one structure, within two limits a
 * hostile request would otherwise use against the server: how many fields
 * there are, and how many empty places their names leave in lists.
 *
 * @param {Iterable<[string, unknown]>} entries
 * @param {number} maxFields
 * @returns {{ ok: true, data: Record<string, any> } | { ok: false, status: 400 | 413, detail: string }}
 */
function structureOf(entries, maxFields) {
  const list = [...entries];
  if (list.length > maxFields) return { ok: false, status: 413, detail: `The form has more than ${maxFields} fields.` };
  try {
    return { ok: true, data: toStructure(list) };
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, status: 400, detail: error.message };
    throw error;
  }
}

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
 * What comes back is what the client chose to send, so a handler reads
 * the fields it knows by name and checks each one: a field it expects as
 * text may be a list or an object (`name[x]=1`), and an object built from
 * a form has no prototype, so `String()` of it throws. Do not copy `data`
 * onto an ordinary object with `Object.assign`: a field named `__proto__`
 * would become that object's prototype.
 *
 * @param {{ method: string, url: string, headers: Headers, body: ReadableStream<Uint8Array> | null }} request
 * @param {{ limit?: number, maxFields?: number }} [options] - limit: most
 *   bytes of body to read (default 1 MB). maxFields: most fields a form or
 *   a query may have (default 1000)
 * @returns {Promise<
 *   { ok: true, method: string, encoding: 'json' | 'urlencoded' | 'multipart' | 'query', data: Record<string, any> }
 *   | { ok: false, status: 400 | 413, detail: string }>}
 */
export async function readForm(request, { limit = 1048576, maxFields = 1000 } = {}) {
  const method = request.method.toUpperCase();
  if (!BODY_METHODS.has(method)) {
    const built = structureOf(new URL(request.url).searchParams, maxFields);
    return built.ok ? { ok: true, method, encoding: 'query', data: built.data } : built;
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
    const built = structureOf(new URLSearchParams(new TextDecoder().decode(bytes)), maxFields);
    if (!built.ok) return built;
    data = built.data;
  } else if (/^\s*multipart\/form-data\b/i.test(type)) {
    encoding = 'multipart';
    let form;
    try {
      form = await new Response(bytes, { headers: { 'content-type': type } }).formData();
    } catch {
      return { ok: false, status: 400, detail: 'The body is not a valid multipart form.' };
    }
    // An empty file input sends a file with no name and no content: leave it out.
    const built = structureOf([...form].filter(([, value]) => typeof value === 'string' || value.size > 0 || value.name !== ''), maxFields);
    if (!built.ok) return built;
    data = built.data;
  } else {
    encoding = 'json';
    let parsed;
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      // A body of another type, or of none, was read as JSON because a script
      // may post JSON that way. Its sender may just as well have meant a
      // form (enctype="text/plain"), so the answer names both.
      const saysJson = /^\s*application\/([\w.-]+\+)?json\b/i.test(type);
      return { ok: false, status: 400, detail: saysJson ? 'The body is not valid JSON.' : 'The body is neither a form nor valid JSON.' };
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
 * opposed to a script reading it? Browsers say so in Sec-Fetch-Mode. They
 * leave it out on plain http at a name that is not this machine, and
 * older ones never send it. Then `Accept` decides: a navigation accepts
 * HTML and never asks for JSON by name; a script that follows the
 * contract always names problem JSON.
 * @param {{ headers: Headers }} request
 * @returns {boolean}
 */
export function isNavigation(request) {
  const mode = request.headers.get('sec-fetch-mode');
  if (mode !== null) return mode.toLowerCase() === 'navigate';
  return acceptsHtml(request) && !/application\/([\w.-]+\+)?json\b/i.test(request.headers.get('accept') ?? '');
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** @param {unknown} text */
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ESCAPES[/** @type {keyof typeof ESCAPES} */ (c)]);
}

/**
 * The page the request came from, when it is on this origin: the page a
 * form was posted from, for a link back to it. Another site's address is
 * never returned, so it is never put on a page.
 * @param {{ url: string, headers: Headers }} request
 * @returns {string | null}
 */
export function sameOriginReferer(request) {
  try {
    const referer = new URL(request.headers.get('referer') ?? '');
    return referer.origin === new URL(request.url).origin ? referer.href : null;
  } catch {
    return null;
  }
}

/**
 * The sentences a generated page writes itself, for a site in another
 * language. Each one left out is the English below.
 *
 * @typedef {object} PageText
 * @property {string} [title] - The heading of a page that refuses or reports errors ("There is a problem")
 * @property {string} [back] - How to return to the form
 * @property {string} [again] - The text of the link to the form, empty
 * @property {string} [onward] - The text of the link on a page that confirms ("Return to the page you were on")
 * @property {string} [lang] - The page's language, for `<html lang>` ("en")
 */

const PAGE_TEXT = {
  title: 'There is a problem',
  back: 'Use your browser\'s Back button to return to the form. It keeps most of what you entered; a password or a chosen file may have to be entered again.',
  again: 'Or open the form again, empty',
  onward: 'Return to the page you were on',
  lang: 'en',
};

/**
 * A small complete page, for an endpoint that has no template: the title
 * as a heading, each message as a paragraph, `list` as a list. With `back`
 * (true, or the address of the form) it tells the reader how to return.
 * With `onward` (an address) a page that confirms links there, so that it
 * is not a dead end. Every text is escaped.
 *
 * @param {number} status
 * @param {{ title: string, messages?: string[], list?: string[], back?: string | boolean | null, onward?: string | null, text?: PageText }} content
 * @param {Record<string, string>} [headers]
 * @returns {Response}
 */
export function page(status, { title, messages = [], list = [], back = null, onward = null, text = {} }, headers = {}) {
  const words = { ...PAGE_TEXT, ...text };
  const parts = [
    `<h1>${escapeHtml(title)}</h1>`,
    ...messages.map((message) => `<p>${escapeHtml(message)}</p>`),
  ];
  if (list.length) parts.push(`<ul>\n${list.map((item) => `<li>${escapeHtml(item)}</li>`).join('\n')}\n</ul>`);
  if (back) {
    parts.push(`<p>${escapeHtml(words.back)}</p>`);
    if (typeof back === 'string') parts.push(`<p><a href="${escapeHtml(back)}">${escapeHtml(words.again)}</a></p>`);
  }
  if (onward) parts.push(`<p><a href="${escapeHtml(onward)}">${escapeHtml(words.onward)}</a></p>`);
  const html = `<!doctype html>
<html lang="${escapeHtml(words.lang)}">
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
 * A page of this site to send a visitor to after a write, taken from the
 * server's own configuration (never from the request): a path that starts
 * with one `/`. Anything else is not used, and the operator is told. A
 * full address, `//host` and `/\host` would all take the visitor to
 * another site, and white space or a control character has no place in a
 * header.
 *
 * A header holds bytes, not text, so a character outside ASCII is written
 * as its UTF-8 escapes: `/感謝/` is returned as `/%E6%84%9F%E8%AC%9D/`,
 * which is the address a browser asks for when it follows a link to that
 * page. Left as text it would stop the answer after the write was done.
 * Nothing else in the path is changed.
 *
 * @param {unknown} value - The setting, as the environment gives it
 * @param {string} name - The setting's name, for the log
 * @returns {string | null}
 */
export function donePath(value, name) {
  if (value === undefined || value === null || value === '') return null;
  const path = typeof value === 'string' ? value.trim() : '';
  // One slash, then no second slash or backslash; no white space, no control character.
  if (/^\/(?![/\\])[^\s\\\u0000-\u001f\u007f]*$/.test(path)) {
    try {
      return path.replace(/[^\u0000-\u007f]+/g, (run) => encodeURIComponent(run));
    } catch {
      // Half of a surrogate pair: not text, so not an address.
    }
  }
  console.error(`[go] ${name} is not a path on this site (it must start with one "/"), so it is not used.`);
  return null;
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
 * @param {{ render?: (problem: { detail?: string, errors: { detail: string, pointer?: string }[] }) => string, headers?: Record<string, string>, text?: PageText }} [options]
 *   `text`: the generated page's own sentences, for a site in another language
 * @returns {Response}
 */
export function invalid(request, problemBody, { render, headers = {}, text = {} } = {}) {
  if (render && acceptsHtml(request)) {
    return new Response(render(problemBody), { status: 422, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
  }
  if (isNavigation(request)) {
    return page(422, {
      title: text.title ?? PAGE_TEXT.title,
      messages: problemBody.detail ? [problemBody.detail] : [],
      list: problemBody.errors.map((error) => error.detail),
      back: sameOriginReferer(request) ?? true,
      text,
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
 * @param {{ text?: PageText }} [options] - `text`: the generated page's own
 *   sentences, for a site in another language
 * @returns {Response}
 */
export function refuse(request, status, detail, headers = {}, { text = {} } = {}) {
  if (isNavigation(request)) {
    return page(status, { title: text.title ?? PAGE_TEXT.title, messages: [detail], back: sameOriginReferer(request) ?? true, text }, headers);
  }
  return problem(status, { detail, headers });
}
