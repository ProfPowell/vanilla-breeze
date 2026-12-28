/**
 * Shared HTML escaping and safe-href utilities.
 *
 * Pure, DOM-free helpers for safely interpolating untrusted text and URLs
 * into HTML templates and attributes.
 */

const HTML_ESCAPE_MAP = /** @type {const} */ ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
});

/**
 * Escape a value for safe interpolation into HTML text content.
 *
 * @param {unknown} str
 * @returns {string}
 */
export function escapeHtml(str) {
  if (str == null) return '';
  return String(str).replace(
    /[&<>"']/g,
    (ch) => HTML_ESCAPE_MAP[/** @type {keyof typeof HTML_ESCAPE_MAP} */ (ch)],
  );
}

/**
 * Escape a value for safe interpolation into an HTML attribute value.
 *
 * @param {unknown} str
 * @returns {string}
 */
export function escapeAttr(str) {
  return escapeHtml(str);
}

/**
 * Validate a URL for safe use in an `href` attribute.
 * Strips ASCII control characters, trims whitespace, blocks `javascript:`,
 * `vbscript:`, and `data:` (as well as any non-allowlisted scheme), and
 * returns the cleaned URL string or `null` if unsafe or empty.
 *
 * @param {unknown} url
 * @param {{ allowRelative?: boolean, allowMailto?: boolean }} [options]
 * @returns {string | null}
 */
export function safeHref(url, { allowRelative = true, allowMailto = true } = {}) {
  if (typeof url !== 'string') return null;

  // Strip ASCII C0 control characters and DEL, then trim outer whitespace.
  const cleaned = url.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
  if (!cleaned) return null;

  // Inspect scheme without whitespace so obfuscated schemes cannot bypass checks.
  const compact = cleaned.replace(/\s+/g, '');
  if (/^(javascript|vbscript|data):/i.test(compact)) return null;

  const hasScheme = /^[a-z][a-z\d+\-.]*:/i.test(compact);
  if (!hasScheme) {
    if (!allowRelative) return null;
    try {
      const resolved = new URL(cleaned, 'https://vb.invalid/');
      return resolved.protocol === 'http:' || resolved.protocol === 'https:' ? cleaned : null;
    } catch {
      return null;
    }
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return cleaned;
    if (allowMailto && parsed.protocol === 'mailto:') return cleaned;
    return null;
  } catch {
    return null;
  }
}
