/**
 * format-duration-init: Locale-aware ISO 8601 duration formatting
 *
 * Enhances <time> elements with data-format-duration to replace their text
 * with a locale-aware formatted duration using Intl.DurationFormat (with a
 * localized Intl.NumberFormat unit-list fallback where unsupported).
 *
 * @attr {string} data-format-duration - Format style: "" / "short" (default), "long", "narrow", "digital"
 * @attr {string} data-locale - Locale override (e.g., "de-DE"); else the nearest [lang], else <html lang>
 *
 * Reads the standard HTML `datetime` attribute as an ISO 8601 duration
 * (e.g. "PT2H5M30S", "P3DT4H", "PT45M"). Invalid or non-duration values
 * leave the authored text as written. Moves the authored text to `title`
 * unless a `title` is already authored.
 *
 * Re-formats when datetime, data-format-duration, data-locale or any lang
 * attribute changes. Enhanced elements are tracked in a WeakSet, so clones
 * are formatted on insert.
 *
 * @example
 * <time datetime="PT2H5M30S" data-format-duration>2h 5m 30s</time>
 * <time datetime="PT2H5M30S" data-format-duration="long">2 hours, 5 minutes, 30 seconds</time>
 * <time datetime="PT2H5M30S" data-format-duration="digital">2:05:30</time>
 */

import { formatLocale } from '../lib/number-format.js';
import { formatDuration } from '../lib/i18n.js';
import { registerInit } from './_init-registry.js';

const SELECTOR = 'time[data-format-duration]';
const WATCHED = ['datetime', 'data-format-duration', 'data-locale', 'lang'];
const MARKER = 'data-format-duration-init';
const STYLES = new Set(['long', 'short', 'narrow', 'digital']);

/** @type {WeakSet<Element>} */
const enhanced = new WeakSet();
/** @type {WeakMap<Element, { text: string, authoredTitle: boolean }>} */
const origins = new WeakMap();

/**
 * Initialize format-duration elements within a root element
 * @param {Element|Document} root - Root element to search within
 */
function initFormatDuration(root = document) {
  root.querySelectorAll(SELECTOR).forEach(enhanceDuration);
}

/**
 * Enhance a single <time> element with formatted duration display
 * @param {Element} el - The time element to enhance
 */
function enhanceDuration(el) {
  if (enhanced.has(el)) return;
  enhanced.add(el);
  if (!origins.has(el)) {
    origins.set(el, {
      text: el.textContent.trim(),
      authoredTitle: el.hasAttribute('title') && !el.hasAttribute(MARKER),
    });
  }
  el.setAttribute(MARKER, '');
  applyDuration(el);
}

/**
 * Write the formatted duration into the element. An invalid or non-duration
 * datetime leaves the authored text unchanged.
 * @param {Element} el
 */
function applyDuration(el) {
  const raw = el.getAttribute('datetime')?.trim();
  if (!raw) return;

  const rawStyle = el.getAttribute('data-format-duration') || 'short';
  const style = /** @type {'long'|'short'|'narrow'|'digital'} */ (
    STYLES.has(rawStyle) ? rawStyle : 'short'
  );
  const formatted = formatDuration(raw, formatLocale(el), { style });
  if (formatted === null) return;

  const origin = origins.get(el);
  if (!origin?.authoredTitle && origin?.text) el.setAttribute('title', origin.text);
  el.textContent = formatted;
}

registerInit(SELECTOR, enhanceDuration, {
  attributes: WATCHED,
  onAttribute: (target, attrName) => {
    if (attrName === 'lang') {
      if (target.matches(SELECTOR) && enhanced.has(target)) applyDuration(target);
      target.querySelectorAll(SELECTOR).forEach((el) => { if (enhanced.has(el)) applyDuration(el); });
    } else if (target.matches(SELECTOR)) {
      if (enhanced.has(target)) applyDuration(target);
      else if (target.isConnected) enhanceDuration(target);
    }
  },
});

export { initFormatDuration };
