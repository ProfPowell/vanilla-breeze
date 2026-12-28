/**
 * view-transition-init: Declarative view-transition-name assignment
 *
 * Sets view-transition-name from data-vt-name attribute values,
 * eliminating the need for inline styles.
 *
 * @attr {string} data-vt-name - The view-transition-name to assign
 *
 * @example
 * <img data-vt-name="hero-42" src="..." />
 * <!-- equivalent to style="view-transition-name: hero-42" -->
 */

import { registerInit } from './_init-registry.js';

const SELECTOR = '[data-vt-name]';

/**
 * Apply (or clear) the name. Idempotent: no "already done" flag, so clones,
 * re-inserted elements and changed values all end up with the current name.
 * @param {Element} el
 */
function enhance(el) {
  const htmlEl = /** @type {HTMLElement} */ (el);
  // Strip the pre-2026-11 marker attribute if a stale copy is present.
  htmlEl.removeAttribute('data-vt-name-init');
  htmlEl.style.viewTransitionName = htmlEl.dataset.vtName || '';
}

function init(root = document) {
  root.querySelectorAll(SELECTOR).forEach(enhance);
}

registerInit(SELECTOR, enhance, {
  attributes: ['data-vt-name'],
  onAttribute: (el) => enhance(el),
});

export { init as initViewTransitions };
