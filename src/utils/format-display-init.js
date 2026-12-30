/**
 * format-display-init: Locale-aware display names for codes via Intl.DisplayNames
 *
 * Enhances <data> elements with data-format-display to replace their text with
 * the localized display name of a language, region, currency, script, calendar,
 * or date-time field code.
 *
 * @attr {string} data-format-display - DisplayNames type: "" / "language" (default), "region", "currency", "script", "calendar", "dateTimeField"
 * @attr {string} data-display-style - Style: "long" (default), "short", "narrow"
 * @attr {string} data-language-display - For type="language": "dialect" (default) or "standard"
 * @attr {string} data-locale - Locale override (e.g., "fr-FR"), or "self" for language autonyms (each language in its own language); else nearest [lang], else <html lang>
 *
 * Unknown or invalid codes leave the authored fallback text untouched.
 * Re-formats when value, data-format-display, data-display-style,
 * data-language-display, data-locale or any lang attribute changes.
 *
 * @example
 * <data value="ja" data-format-display="language">Japanese</data>
 * <data value="ja" data-format-display="language" data-locale="self">日本語</data>
 * <data value="JP" data-format-display="region">Japan</data>
 * <data value="EUR" data-format-display="currency">Euro</data>
 * <data value="Latn" data-format-display="script">Latin</data>
 */

import { formatLocale } from '../lib/number-format.js';
import { formatDisplayName, usableLocale } from '../lib/i18n.js';
import { registerInit } from './_init-registry.js';

const SELECTOR = 'data[data-format-display]';
const WATCHED = [
  'value', 'data-format-display', 'data-display-style',
  'data-language-display', 'data-locale', 'lang',
];
const TYPES = new Set(['language', 'region', 'currency', 'script', 'calendar', 'dateTimeField']);
const STYLES = new Set(['long', 'short', 'narrow']);
const LANG_DISPLAY = new Set(['dialect', 'standard']);

/** @type {WeakSet<Element>} */
const enhanced = new WeakSet();

/**
 * Initialize format-display elements within a root element
 * @param {Element|Document} root - Root element to search within
 */
function initFormatDisplay(root = document) {
  root.querySelectorAll(SELECTOR).forEach(enhanceDisplay);
}

/**
 * Enhance a single <data> element with a localized display name
 * @param {Element} el - The data element to enhance
 */
function enhanceDisplay(el) {
  if (enhanced.has(el)) return;
  enhanced.add(el);
  el.setAttribute('data-format-display-init', '');
  applyDisplay(el);
}

/**
 * Write the formatted display name into the element. Unknown or invalid
 * codes leave the authored text as written.
 * @param {Element} el
 */
function applyDisplay(el) {
  const code = el.getAttribute('value')?.trim();
  if (!code) return;

  const rawType = el.getAttribute('data-format-display') || 'language';
  if (!TYPES.has(rawType)) return;
  const type = /** @type {Intl.DisplayNamesType} */ (rawType);

  const rawStyle = el.getAttribute('data-display-style') || 'long';
  const style = /** @type {Intl.RelativeTimeFormatStyle} */ (STYLES.has(rawStyle) ? rawStyle : 'long');

  /** @type {Omit<Intl.DisplayNamesOptions, 'type'>} */
  const opts = { style, fallback: 'none' };
  if (type === 'language') {
    const ld = el.getAttribute('data-language-display');
    if (ld && LANG_DISPLAY.has(ld)) {
      opts.languageDisplay = /** @type {'dialect'|'standard'} */ (ld);
    }
  }

  // data-locale="self" on a language code renders its autonym (e.g. "ja" → "日本語").
  const localeAttr = el.getAttribute('data-locale');
  const locale = type === 'language' && localeAttr === 'self'
    ? usableLocale(code)
    : formatLocale(el);

  const formatted = formatDisplayName(code, type, locale, opts);
  if (formatted) el.textContent = formatted;
}

registerInit(SELECTOR, enhanceDisplay, {
  attributes: WATCHED,
  onAttribute: (target, attrName) => {
    if (attrName === 'lang') {
      if (target.matches(SELECTOR) && enhanced.has(target)) applyDisplay(target);
      target.querySelectorAll(SELECTOR).forEach((el) => { if (enhanced.has(el)) applyDisplay(el); });
    } else if (target.matches(SELECTOR)) {
      if (enhanced.has(target)) applyDisplay(target);
      else if (target.isConnected) enhanceDisplay(target);
    }
  },
});

export { initFormatDisplay };
