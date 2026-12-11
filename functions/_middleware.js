/**
 * Cloudflare Pages Functions authentication middleware.
 *
 * Protects:
 *   - `/api/analytics/stats` and any non-public `/api/analytics/*` routes
 *
 * Public analytics routes that remain unauthenticated:
 *   - `POST` / `OPTIONS` `/api/analytics/hit`     (write-only ingest)
 *   - `POST` / `OPTIONS` `/api/analytics/events`  (write-only ingest)
 *   - `POST` / `OPTIONS` `/api/analytics/click`   (write-only ingest)
 *   - `GET` / `HEAD` / `OPTIONS` `/api/analytics/popular` (public widget feed)
 *
 * `/go/*` endpoints enforce their own origin/CORS guard (`functions/_lib/go/guard.js`)
 * and server-secret auth (`GO_EMAIL_SECRET`); this middleware passes them through
 * untouched while ensuring `Cache-Control: no-store` on every `/go/*` response.
 *
 * Authentication modes (configured via Cloudflare Pages secrets):
 *   - Bearer token: `env.VB_ADMIN_TOKEN`
 *   - HTTP Basic Auth: `env.VB_STATS_USER` + `env.VB_STATS_PASS`
 *
 * Fail-closed: if neither auth mechanism is configured in `env`, protected
 * routes return `503 Service Unavailable` and never fail open.
 */

const encoder = new TextEncoder();

const PUBLIC_ANALYTICS_INGEST = new Set([
  '/api/analytics/hit',
  '/api/analytics/events',
  '/api/analytics/click',
]);

const PUBLIC_ANALYTICS_READ = new Set([
  '/api/analytics/popular',
]);

/**
 * Constant-time UTF-8 string comparison using Web Crypto SHA-256 digests so
 * neither string length nor prefix matches leak via timing.
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {Promise<boolean>}
 */
export async function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

/**
 * Normalize a request pathname for route classification so repeated slashes,
 * trailing slashes, case variants, percent-encoded characters, backslashes, or
 * dot-segment traversals (`.` / `..`) cannot bypass auth rules.
 * Returns `null` on malformed percent-encoding.
 *
 * @param {string} rawPathname
 * @returns {string | null}
 */
export function normalizePathname(rawPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
  const segments = [];
  for (const part of decoded.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      segments.pop();
    } else {
      segments.push(part);
    }
  }
  return `/${segments.join('/')}`.toLowerCase();
}

/**
 * Classify a normalized pathname + HTTP method into an access policy bucket.
 *
 * @param {string} normalizedPath
 * @param {string} [method]
 * @returns {'go_passthrough' | 'public_ingest' | 'public_read' | 'protected_analytics' | 'passthrough'}
 */
export function classifyRoute(normalizedPath, method) {
  const upperMethod = String(method || 'GET').toUpperCase();

  if (normalizedPath === '/go' || normalizedPath.startsWith('/go/')) {
    return 'go_passthrough';
  }

  if (normalizedPath === '/api/analytics' || normalizedPath.startsWith('/api/analytics/')) {
    if (
      (upperMethod === 'POST' || upperMethod === 'OPTIONS') &&
      PUBLIC_ANALYTICS_INGEST.has(normalizedPath)
    ) {
      return 'public_ingest';
    }
    if (
      (upperMethod === 'GET' || upperMethod === 'HEAD' || upperMethod === 'OPTIONS') &&
      PUBLIC_ANALYTICS_READ.has(normalizedPath)
    ) {
      return 'public_read';
    }
    return 'protected_analytics';
  }

  return 'passthrough';
}

function buildWwwAuthenticate(hasBasic, hasBearer) {
  if (hasBasic && hasBearer) return 'Basic realm="Vanilla Breeze Admin", Bearer realm="Vanilla Breeze Admin"';
  if (hasBasic) return 'Basic realm="Vanilla Breeze Admin"';
  return 'Bearer realm="Vanilla Breeze Admin"';
}

/**
 * Verify admin credentials on a request against `env.VB_ADMIN_TOKEN` and/or
 * `env.VB_STATS_USER` + `env.VB_STATS_PASS`.
 *
 * @param {Request} request
 * @param {Record<string, unknown> | undefined} env
 * @returns {Promise<{ ok: true, scheme: 'bearer' | 'basic' } | { ok: false, status: number, code: string, message: string, wwwAuthenticate?: string }>}
 */
export async function verifyAdminAuth(request, env) {
  const hasBearer = typeof env?.VB_ADMIN_TOKEN === 'string' && env.VB_ADMIN_TOKEN.length > 0;
  const hasBasic =
    typeof env?.VB_STATS_USER === 'string' &&
    env.VB_STATS_USER.length > 0 &&
    typeof env?.VB_STATS_PASS === 'string' &&
    env.VB_STATS_PASS.length > 0;

  if (!hasBearer && !hasBasic) {
    return {
      ok: false,
      status: 503,
      code: 'auth_not_configured',
      message: 'Admin authentication is not configured for this deployment.',
    };
  }

  const wwwAuthenticate = buildWwwAuthenticate(hasBasic, hasBearer);
  const authHeader = request.headers.get('authorization');
  if (!authHeader || typeof authHeader !== 'string') {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized',
      message: 'Valid admin credentials are required.',
      wwwAuthenticate,
    };
  }

  const spaceIdx = authHeader.indexOf(' ');
  if (spaceIdx <= 0) {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized',
      message: 'Malformed Authorization header.',
      wwwAuthenticate,
    };
  }

  const scheme = authHeader.slice(0, spaceIdx).toLowerCase();
  const credential = authHeader.slice(spaceIdx + 1).trim();

  if (scheme === 'bearer' && hasBearer && credential.length > 0) {
    if (await timingSafeEqual(credential, env.VB_ADMIN_TOKEN)) {
      return { ok: true, scheme: 'bearer' };
    }
  } else if (scheme === 'basic' && hasBasic && credential.length > 0) {
    let decoded;
    try {
      decoded = atob(credential);
    } catch {
      decoded = null;
    }
    if (decoded !== null) {
      const sep = decoded.indexOf(':');
      if (sep !== -1) {
        const user = decoded.slice(0, sep);
        const pass = decoded.slice(sep + 1);
        const [userOk, passOk] = await Promise.all([
          timingSafeEqual(user, env.VB_STATS_USER),
          timingSafeEqual(pass, env.VB_STATS_PASS),
        ]);
        if (userOk && passOk) {
          return { ok: true, scheme: 'basic' };
        }
      }
    }
  }

  return {
    ok: false,
    status: 401,
    code: 'unauthorized',
    message: 'Invalid admin credentials.',
    wwwAuthenticate,
  };
}

function authErrorResponse(result) {
  const headers = {
    'content-type': 'application/json',
    'cache-control': 'no-store',
  };
  if (result.wwwAuthenticate) {
    headers['www-authenticate'] = result.wwwAuthenticate;
  }
  return new Response(
    JSON.stringify({
      error: result.code,
      message: result.message,
      status: result.status,
    }),
    { status: result.status, headers },
  );
}

function ensureNoStore(response) {
  const currentCC = response.headers.get('cache-control') || '';
  if (currentCC.toLowerCase().includes('no-store')) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set('cache-control', 'no-store');
  const body = response.status === 204 || response.status === 304 ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Cloudflare Pages Functions root middleware entry point.
 *
 * @param {{ request: Request, env?: Record<string, unknown>, data?: Record<string, unknown>, next: () => Promise<Response> }} context
 * @returns {Promise<Response>}
 */
export async function onRequest(context) {
  const { request, env, next } = context;

  let pathname;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return new Response(JSON.stringify({ error: 'bad_request', message: 'Invalid URL', status: 400 }), {
      status: 400,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  const normalized = normalizePathname(pathname);
  if (normalized === null) {
    return new Response(
      JSON.stringify({ error: 'bad_request', message: 'Malformed request path', status: 400 }),
      {
        status: 400,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      },
    );
  }

  const bucket = classifyRoute(normalized, request.method);
  if (bucket === 'passthrough' || bucket === 'public_ingest' || bucket === 'public_read') {
    return next();
  }

  if (bucket === 'go_passthrough') {
    return ensureNoStore(await next());
  }

  const auth = await verifyAdminAuth(request, env);
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  if (!context.data || typeof context.data !== 'object') {
    context.data = {};
  }
  context.data.authenticated = true;
  context.data.authScheme = auth.scheme;

  return ensureNoStore(await next());
}
