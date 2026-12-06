/**
 * Cross-site check for unsafe requests, and CORS for the origins a site
 * has listed (form contract, server rule 2).
 *
 * A browser says where a request came from: `Sec-Fetch-Site` in every
 * current browser, `Origin` before that. A request with neither does not
 * come from a browser (curl, a server, a script) and carries no user's
 * cookies to abuse, so it passes.
 *
 * GO_ALLOWED_ORIGINS is a comma-separated list of origins that may post
 * from another site. It is empty by default: first party only.
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The configured list as a set of origins. Each entry is reduced to its
 * origin, so `https://a.example/` and `https://a.example/app` both mean
 * `https://a.example`. An entry that is not a URL lists nothing, and
 * neither does `null`: it would admit every sandboxed frame and local
 * file. A mistake in the setting can only narrow the list.
 */
function allowedOrigins() {
  const origins = new Set();
  for (const entry of (process.env.GO_ALLOWED_ORIGINS ?? '').split(',')) {
    try {
      const { origin } = new URL(entry.trim());
      if (origin !== 'null') origins.add(origin);
    } catch {
      // Not a URL: it lists nothing.
    }
  }
  return origins;
}

/** @param {string} origin */
function corsFor(origin) {
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
}

/** @param {string} value */
function hostOf(value) {
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

/**
 * May this request change state?
 *
 * @param {import('express').Request} req
 * @returns {{ allowed: true, cors: Record<string, string> } | { allowed: false }}
 *   `cors` holds the headers to add to the response: empty for this origin,
 *   the origin's own name for a listed one. A safe request from a listed
 *   origin gets them too, so that its page can read the answer; no other
 *   origin is named, so no other page can.
 */
export function guard(req) {
  const site = req.get('sec-fetch-site');
  const origin = req.get('origin');
  const listed = origin !== undefined && allowedOrigins().has(origin);

  if (SAFE_METHODS.has(req.method)) {
    return { allowed: true, cors: listed && site !== 'same-origin' ? corsFor(origin) : {} };
  }

  if (site === 'same-origin' || site === 'none') return { allowed: true, cors: {} };
  // same-site, cross-site, or a value this code does not know: another site.
  if (site !== undefined) return listed ? { allowed: true, cors: corsFor(origin) } : { allowed: false };

  // No Sec-Fetch-Site: an older browser, or not a browser.
  if (origin === undefined) return { allowed: true, cors: {} };
  const host = hostOf(origin);
  if (host !== null && host === req.get('host')) return { allowed: true, cors: {} };
  return listed ? { allowed: true, cors: corsFor(origin) } : { allowed: false };
}

/**
 * Answer a CORS preflight for an endpoint behind guard(): 204 naming a
 * listed origin, 403 with no CORS headers for any other.
 *
 * One path can hold a list anyone may read and a route that changes
 * something (`GET` and `POST /go/notify/subscribe`). A preflight says which
 * method it asks about, so `open` names the ones that are for every
 * origin: asked about one of those, the answer is for every origin too.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {string} methods - The methods to allow a listed origin, e.g. `'POST, OPTIONS'`
 * @param {string} [open] - The methods of this path that are for every origin, e.g. `'GET'`
 */
export function preflight(req, res, methods, open = '') {
  const asked = (req.get('access-control-request-method') ?? '').trim().toUpperCase();
  if (asked !== '' && open.split(',').some((method) => method.trim().toUpperCase() === asked)) {
    res.set({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': `${open}, OPTIONS`,
      'Access-Control-Allow-Headers': allowedHeaders(req.get('access-control-request-headers')),
    });
    res.status(204).end();
    return;
  }

  const origin = req.get('origin');
  if (origin === undefined || !allowedOrigins().has(origin)) {
    res.status(403).end();
    return;
  }
  res.set({
    ...corsFor(origin),
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': allowedHeaders(req.get('access-control-request-headers')),
  });
  res.status(204).end();
}

/** A header name, as HTTP defines one. */
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * The request headers a preflight is told it may send: the two a service
 * client always may, and the ones it asks about. A site configures headers
 * for its service client (an Authorization, a tenant), and a form may
 * promote one with `data-header`. A page that gets an answer here at all is
 * one that may call the route, so it may send what it asks to send; the
 * handler reads what it reads. Only what can be a header name is repeated.
 *
 * @param {string | undefined} requested - Access-Control-Request-Headers
 * @returns {string}
 */
function allowedHeaders(requested) {
  const names = new Map([['content-type', 'Content-Type'], ['authorization', 'Authorization']]);
  for (const name of (requested ?? '').split(',').map((part) => part.trim())) {
    if (HEADER_NAME.test(name) && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return [...names.values()].join(', ');
}
