/**
 * Shared helpers — JSON responses, error envelope, CORS, body parsing.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

/**
 * JSON response. The wildcard CORS headers are for the read endpoints; an
 * endpoint that is not for every origin passes `{ cors: false }`.
 *
 * @param {unknown} body
 * @param {number} [status]
 * @param {Record<string, string>} [extraHeaders]
 * @param {{ cors?: boolean }} [options]
 */
export function json(body, status = 200, extraHeaders = {}, { cors = true } = {}) {
  return new Response(body == null ? '' : JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...(cors ? CORS_HEADERS : {}),
      ...extraHeaders,
    },
  });
}

/**
 * Standard error envelope per /docs/extensibility/service-contracts/.
 *
 * @param {number} status
 * @param {string} code
 * @param {string} message
 * @param {{ cors?: boolean, headers?: Record<string, string> }} [options]
 */
export function err(status, code, message, { cors = true, headers = {} } = {}) {
  return json({ error: code, message, status }, status, headers, { cors });
}

/** Read JSON body — returns `undefined` on parse error so callers can 400. */
export async function readJson(request) {
  const text = await request.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * A JSON object, as opposed to a list, a string, a number or null.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** CORS preflight — always 204. */
export function handlePreflight() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/** Generate a short prefixed id. */
export function newId(prefix) {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Guard for handlers that need the VB_KV binding. Returns a 503 if the
 * binding is missing — useful before the KV namespace is provisioned in
 * production so visitors see a clean error instead of an internal 500.
 *
 * @param {any} env
 * @param {{ cors?: boolean, headers?: Record<string, string> }} [options] -
 *   As err() takes them: `{ cors: false }` for a route that is not for
 *   every origin.
 * @returns {Response | null} `null` when KV is bound, otherwise a 503.
 */
export function requireKV(env, options) {
  if (env?.VB_KV) return null;
  return err(
    503,
    'service_unavailable',
    'VB_KV binding is not configured for this Pages project. See admin/reference-implementations/cloudflare/README.md for setup.',
    options,
  );
}
