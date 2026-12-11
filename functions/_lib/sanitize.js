/**
 * Shared path / URL / payload sanitization helpers for analytics ingest.
 */

const encoder = new TextEncoder();

/**
 * Resolve the D1 binding regardless of what it was named in wrangler.toml
 * or the Cloudflare dashboard. Accepts either the short `DB` or the
 * descriptive `vanilla_breeze_analytics` variable name.
 *
 * @param {Record<string, any> | undefined} env
 * @returns {any}
 */
export function getDB(env) {
  return env?.vanilla_breeze_analytics ?? env?.DB ?? null;
}

const MAX_PATH = 512;
const MAX_DOMAIN = 253;
const MAX_TAXON = 128;

export const MAX_PROPS_BYTES = 4096;
export const MAX_PROPS_KEYS = 32;
export const MAX_PROPS_DEPTH = 2;
export const MAX_PROPS_STRING = 512;

export const MAX_HIT_BODY_BYTES = 8 * 1024;
export const MAX_EVENTS_BODY_BYTES = 64 * 1024;
export const MAX_CLICK_BODY_BYTES = 4 * 1024;

/**
 * Normalise a path string: trim whitespace, cap length, strip control chars.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function sanitizePath(raw) {
  if (typeof raw !== 'string') return '';
  // Keep only a leading slash + printable chars; cap at MAX_PATH.
  const cleaned = raw.trim().replace(/[\u0000-\u001F\u007F]/g, '');
  const path = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return path.length > MAX_PATH ? path.slice(0, MAX_PATH) : path;
}

/**
 * Normalise an optional taxonomy string field (persona, activity, topic, etc.).
 *
 * @param {unknown} raw
 * @returns {string | null}
 */
export function sanitizeTaxon(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\u0000-\u001F\u007F]/g, '');
  if (!cleaned) return null;
  return cleaned.length > MAX_TAXON ? cleaned.slice(0, MAX_TAXON) : cleaned;
}

/**
 * Extract the hostname from a URL string, or return the string trimmed + capped.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function extractDomain(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  try {
    const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    return url.hostname.slice(0, MAX_DOMAIN).toLowerCase();
  } catch {
    return raw.trim().slice(0, MAX_DOMAIN).toLowerCase();
  }
}

function sanitizePropValue(value, depth, seen) {
  if (value === null) return null;
  const t = typeof value;
  if (t === 'boolean') return value;
  if (t === 'number') return Number.isFinite(value) ? value : undefined;
  if (t === 'string') {
    const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    return cleaned.length > MAX_PROPS_STRING ? cleaned.slice(0, MAX_PROPS_STRING) : cleaned;
  }
  if (t !== 'object') return undefined;

  // Nested objects/arrays are only permitted while below MAX_PROPS_DEPTH.
  if (depth >= MAX_PROPS_DEPTH) return undefined;
  if (seen.has(value)) return undefined;

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const out = [];
      const limit = Math.min(value.length, MAX_PROPS_KEYS);
      for (let i = 0; i < limit; i++) {
        const sanitized = sanitizePropValue(value[i], depth + 1, seen);
        if (sanitized !== undefined) out.push(sanitized);
      }
      return out;
    }

    const out = {};
    let count = 0;
    for (const key of Object.keys(value)) {
      if (count >= MAX_PROPS_KEYS) break;
      const safeKey = key.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 64);
      if (!safeKey) continue;
      const sanitized = sanitizePropValue(value[key], depth + 1, seen);
      if (sanitized !== undefined) {
        out[safeKey] = sanitized;
        count++;
      }
    }
    return count > 0 ? out : undefined;
  } finally {
    seen.delete(value);
  }
}

/**
 * Stringify a props object for storage with strict DoS bounds:
 *   - max 32 keys per object (and max 32 array items)
 *   - max nesting depth 2
 *   - max 4096 UTF-8 bytes serialized
 * Drops non-JSON / cyclic / oversized values safely.
 *
 * @param {unknown} props
 * @returns {string | null}
 */
export function stringifyProps(props) {
  if (!props || typeof props !== 'object' || Array.isArray(props)) return null;
  try {
    const seen = new Set();
    const cleaned = sanitizePropValue(props, 0, seen);
    if (!cleaned || typeof cleaned !== 'object') return null;

    const str = JSON.stringify(cleaned);
    if (!str || str === '{}') return null;
    if (encoder.encode(str).byteLength <= MAX_PROPS_BYTES) return str;

    // Progressively pack keys until we hit MAX_PROPS_BYTES so output stays valid JSON.
    const bounded = {};
    let lastValid = null;
    for (const [k, v] of Object.entries(cleaned)) {
      bounded[k] = v;
      const candidate = JSON.stringify(bounded);
      if (encoder.encode(candidate).byteLength <= MAX_PROPS_BYTES) {
        lastValid = candidate;
      } else {
        delete bounded[k];
      }
    }
    return lastValid;
  } catch {
    return null;
  }
}

/**
 * Parse a JSON request body while enforcing a strict UTF-8 byte limit.
 * Returns `{ ok: true, data }` or `{ ok: false, status: 400 | 413 }`.
 *
 * @param {Request} request
 * @param {number} maxBytes
 * @returns {Promise<{ ok: true, data: any } | { ok: false, status: 400 | 413 }>}
 */
export async function readBoundedJson(request, maxBytes) {
  const contentLengthHeader = request.headers?.get('content-length');
  if (contentLengthHeader !== null && contentLengthHeader !== undefined && contentLengthHeader !== '') {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, status: 413 };
    }
  }

  let text;
  try {
    text = await request.text();
  } catch {
    return { ok: false, status: 400 };
  }

  if (encoder.encode(text).byteLength > maxBytes) {
    return { ok: false, status: 413 };
  }

  try {
    const data = JSON.parse(text);
    return { ok: true, data };
  } catch {
    return { ok: false, status: 400 };
  }
}

/**
 * Generic 204 response used by every ingest endpoint on success.
 *
 * @returns {Response}
 */
export function noContent() {
  return new Response(null, { status: 204 });
}

/**
 * JSON response helper with cache-disabling headers.
 *
 * @param {unknown} data
 * @param {{ status?: number, headers?: Record<string, string> }} [init]
 * @returns {Response}
 */
export function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    status: init.status ?? 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...(init.headers ?? {}),
    },
  });
}
