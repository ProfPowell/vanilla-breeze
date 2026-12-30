/**
 * format-list-init: Locale-aware list formatting
 *
 * Enhances <data> elements with data-format-list to replace their text with
 * a locale-aware joined list using Intl.ListFormat.
 *
 * @attr {string} data-format-list - List type: "" / "conjunction" (default), "disjunction", "unit"
 * @attr {string} data-list-style - Style: "long" (default), "short", "narrow"
 * @attr {string} data-separator - Item delimiter for value (default ","); JSON arrays in value are parsed directly
 * @attr {string} data-locale - Locale override (e.g., "de-DE"); else the nearest [lang], else <html lang>
 *
 * Re-formats when value, data-format-list, data-list-style, data-separator,
 * data-locale or any lang attribute changes. Enhanced elements are tracked in
 * a WeakSet, so clones are formatted on insert.
 *
 * @example
 * <data value="HTML, CSS, JavaScript" data-format-list>HTML, CSS, and JavaScript</data>
 * <data value="PDF, PNG, SVG" data-format-list="disjunction">PDF, PNG, or SVG</data>
 * <data value='["Portland, OR", "Austin, TX"]' data-format-list>Portland, OR and Austin, TX</data>
 */

import { formatLocale } from '../lib/number-format.js';
import { formatList } from '../lib/i18n.js';
import { registerInit } from './_init-registry.js';

const SELECTOR = 'data[data-format-list]';
const WATCHED = ['value', 'data-format-list', 'data-list-style', 'data-separator', 'data-locale', 'lang'];
const TYPES = new Set(['conjunction', 'disjunction', 'unit']);
const STYLES = new Set(['long', 'short', 'narrow']);

/** @type {WeakSet<Element>} */
const enhanced = new WeakSet();

/**
 * Initialize format-list elements within a root element
 * @param {Element|Document} root - Root element to search within
 */
function initFormatList(root = document) {
  root.querySelectorAll(SELECTOR).forEach(enhanceList);
}

/**
 * Enhance a single <data> element with formatted list display
 * @param {Element} el - The data element to enhance
 */
function enhanceList(el) {
  if (enhanced.has(el)) return;
  enhanced.add(el);
  el.setAttribute('data-format-list-init', '');
  applyList(el);
}

/**
 * Parse items from the element's `value` attribute (JSON array or separated string).
 * @param {string} raw
 * @param {string} separator
 * @returns {string[]}
 */
function parseItems(raw, separator) {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim()).filter(Boolean);
      }
    } catch { /* fall back to delimiter split */ }
  }
  return trimmed.split(separator).map((item) => item.trim()).filter(Boolean);
}

/**
 * Write the formatted list into the element. An empty value leaves the
 * authored text as written.
 * @param {Element} el
 */
function applyList(el) {
  const raw = el.getAttribute('value');
  if (raw == null || raw.trim() === '') return;

  const separator = el.getAttribute('data-separator') || ',';
  const items = parseItems(raw, separator);
  if (!items.length) return;

  const rawType = el.getAttribute('data-format-list') || 'conjunction';
  const type = /** @type {Intl.ListFormatType} */ (TYPES.has(rawType) ? rawType : 'conjunction');
  const rawStyle = el.getAttribute('data-list-style') || 'long';
  const style = /** @type {Intl.ListFormatStyle} */ (STYLES.has(rawStyle) ? rawStyle : 'long');

  el.textContent = formatList(items, formatLocale(el), { type, style });
}

registerInit(SELECTOR, enhanceList, {
  attributes: WATCHED,
  onAttribute: (target, attrName) => {
    if (attrName === 'lang') {
      if (target.matches(SELECTOR) && enhanced.has(target)) applyList(target);
      target.querySelectorAll(SELECTOR).forEach((el) => { if (enhanced.has(el)) applyList(el); });
    } else if (target.matches(SELECTOR)) {
      if (enhanced.has(target)) applyList(target);
      else if (target.isConnected) enhanceList(target);
    }
  },
});

export { initFormatList };
