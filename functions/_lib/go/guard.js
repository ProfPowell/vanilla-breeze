/**
 * Cross-site check for unsafe requests, and CORS for the origins a site
 * has listed (form contract, server rule 2).
 *
 * A browser says where a request came from: `Sec-Fetch-Site` in every
 * current browser, `Origin` before that. A request with neither does not
 * come from a browser (curl, a server, a script) and carries no user's
 * cookies to abuse, so it passes.
 *
 * `env.GO_ALLOWED_ORIGINS` lists the origins that may post from another
 * site, as comma-separated text or as a list. It is empty by default: first
 * party only.
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The configured list as a set of origins. It may be the comma-separated
 * text of an environment variable, or a list. Each entry is reduced to its
 * origin, so `https://a.example/` and `https://a.example/app` both mean
 * `https://a.example`. An entry that is not a URL lists nothing, and
 * neither does `null`: it would admit every sandboxed frame and local
 * file. A mistake in the setting can only narrow the list.
 *
 * @param {unknown} list
 * @returns {Set<string>}
 */
function allowedOrigins(list) {
  const entries = Array.isArray(list) ? list : typeof list === 'string' ? list.split(',') : [];
  const origins = new Set();
  for (const entry of entries) {
    try {
      const { origin } = new URL(String(entry).trim());
      if (origin !== 'null') origins.add(origin);
    } catch {
      // Not a URL: it lists nothing.
    }
  }
  return origins;
}

/**
 * @param {string} origin
 * @returns {Record<string, string>}
 */
function corsFor(origin) {
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
}

/**
 * Host of a URL or origin string; null when it has none (`null`, garbage).
 * @param {string} value
 * @returns {string | null}
 */
function hostOf(value) {
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

/**
 * May this request change state? A safe method always may. An unsafe one
 * may when it comes from this origin, from no browser at all, or from an
 * origin on the configured list.
 *
 * @param {{ method: string, url: string, headers: Headers }} request
 * @param {{ GO_ALLOWED_ORIGINS?: string | string[] }} env
 * @returns {{ allowed: true, cors: Record<string, string> } | { allowed: false }}
 *   `cors` holds the headers to add to the response: empty for this origin,
 *   the origin's own name for a listed one. A safe request from a listed
 *   origin gets them too, so that its page can read the answer; no other
 *   origin is named, so no other page can.
 */
export function guard(request, env) {
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  const listed = origin !== null && allowedOrigins(env?.GO_ALLOWED_ORIGINS).has(origin);

  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    return { allowed: true, cors: listed && site !== 'same-origin' ? corsFor(origin) : {} };
  }

  if (site === 'same-origin' || site === 'none') return { allowed: true, cors: {} };
  // same-site, cross-site, or a value this code does not know: another site.
  if (site !== null) return listed ? { allowed: true, cors: corsFor(origin) } : { allowed: false };

  // No Sec-Fetch-Site: an older browser, or not a browser.
  if (origin === null) return { allowed: true, cors: {} };
  const host = hostOf(origin);
  if (host !== null && host === hostOf(request.url)) return { allowed: true, cors: {} };
  return listed ? { allowed: true, cors: corsFor(origin) } : { allowed: false };
}

/**
 * Answer a CORS preflight for an endpoint behind guard(). Only a listed
 * origin needs one: a page never preflights its own origin.
 *
 * One path can hold a list anyone may read and a route that changes
 * something (`GET` and `POST /go/notify/subscribe`). A preflight says which
 * method it asks about, so `open` names the ones that are for every
 * origin: asked about one of those, the answer is for every origin too.
 *
 * @param {{ headers: Headers }} request
 * @param {{ GO_ALLOWED_ORIGINS?: string | string[] }} env
 * @param {string} methods - The methods to allow a listed origin, e.g. `'POST, OPTIONS'`
 * @param {string} [open] - The methods of this path that are for every origin, e.g. `'GET'`
 * @returns {Response} 204 naming the origin (or every origin, for an open
 *   method), or 403 with no CORS headers
 */
export function preflight(request, env, methods, open = '') {
  const asked = (request.headers.get('access-control-request-method') ?? '').trim().toUpperCase();
  if (asked !== '' && open.split(',').some((method) => method.trim().toUpperCase() === asked)) {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': `${open}, OPTIONS`,
        'Access-Control-Allow-Headers': allowedHeaders(request.headers.get('access-control-request-headers')),
      },
    });
  }

  const origin = request.headers.get('origin');
  if (origin === null || !allowedOrigins(env?.GO_ALLOWED_ORIGINS).has(origin)) {
    return new Response(null, { status: 403 });
  }
  return new Response(null, {
    status: 204,
    headers: {
      ...corsFor(origin),
      'Access-Control-Allow-Methods': methods,
      'Access-Control-Allow-Headers': allowedHeaders(request.headers.get('access-control-request-headers')),
    },
  });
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
 * @param {string | null | undefined} requested - Access-Control-Request-Headers
 * @returns {string}
 */
function allowedHeaders(requested) {
  const names = new Map([['content-type', 'Content-Type'], ['authorization', 'Authorization']]);
  for (const name of (requested ?? '').split(',').map((part) => part.trim())) {
    if (HEADER_NAME.test(name) && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return [...names.values()].join(', ');
}
