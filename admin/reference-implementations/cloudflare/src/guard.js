/**
 * Cross-site check for unsafe requests, and CORS for the origins a site
 * has listed (form contract, server rule 2).
 *
 * A browser says where a request came from: `Sec-Fetch-Site` in every
 * current browser, `Origin` before that. A request with neither does not
 * come from a browser (curl, a server, a script) and carries no user's
 * cookies to abuse, so it passes.
 *
 * `env.GO_ALLOWED_ORIGINS` is a comma-separated list of origins that may
 * post from another site. It is empty by default: first party only.
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * @param {string | undefined} list
 * @returns {Set<string>}
 */
function allowedOrigins(list) {
  return new Set((list ?? '').split(',').map((origin) => origin.trim()).filter(Boolean));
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
 * @param {{ GO_ALLOWED_ORIGINS?: string }} [env]
 * @returns {{ allowed: true, cors: Record<string, string> } | { allowed: false }}
 *   `cors` holds the headers to add to the response: empty for this origin,
 *   the origin's own name for a listed one.
 */
export function guard(request, env) {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return { allowed: true, cors: {} };

  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  const listed = origin !== null && allowedOrigins(env?.GO_ALLOWED_ORIGINS).has(origin);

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
 * @param {{ headers: Headers }} request
 * @param {{ GO_ALLOWED_ORIGINS?: string }} [env]
 * @param {string} methods - The methods to allow, e.g. `'POST, OPTIONS'`
 * @returns {Response} 204 naming the origin, or 403 with no CORS headers
 */
export function preflight(request, env, methods) {
  const origin = request.headers.get('origin');
  if (origin === null || !allowedOrigins(env?.GO_ALLOWED_ORIGINS).has(origin)) {
    return new Response(null, { status: 403 });
  }
  return new Response(null, {
    status: 204,
    headers: {
      ...corsFor(origin),
      'Access-Control-Allow-Methods': methods,
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}
