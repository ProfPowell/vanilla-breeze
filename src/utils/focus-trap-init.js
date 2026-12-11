/**
 * focus-trap-init: Keyboard focus trap for dynamic content regions
 *
 * Constrains Tab/Shift+Tab cycling within a container, moves focus
 * into the region on activation, and restores focus on deactivation.
 * Designed for non-modal panels, inline forms, and dynamic sections
 * where native <dialog> focus trapping is not available.
 *
 * Activation: when a [data-focus-trap] element is added to the DOM
 * (or the attribute is added), focus moves to [autofocus] or the
 * first focusable child. The previously focused element is saved.
 *
 * Deactivation: when the element is removed from the DOM (or the
 * attribute is removed), focus returns to the saved element.
 *
 * @attr data-focus-trap - Marks an element as a focus trap boundary.
 *   Optional value controls initial focus behavior:
 *   - "" (empty) — focus first focusable child or [autofocus]
 *   - "no-autofocus" — trap tabs but don't move focus on activation
 *
 * @example
 * <section data-focus-trap>
 *   <input type="text" autofocus>
 *   <button>Save</button>
 *   <button>Cancel</button>
 * </section>
 */

import { registerInit } from './_init-registry.js';

const SELECTOR = '[data-focus-trap]';
const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"]):not([disabled])',
].join(', ');

/** @type {WeakMap<Element, { cleanup: Function, previousFocus: Element | null }>} */
const traps = new WeakMap();
/** @type {HTMLElement[]} */
const trapStack = [];

/**
 * Initialize focus traps within a root element
 * @param {Element|Document} root
 */
function initFocusTraps(root = document) {
  root.querySelectorAll(SELECTOR).forEach(el => activateTrap(/** @type {HTMLElement} */ (el)));
}

/**
 * Activate a focus trap on an element
 * @param {HTMLElement} container
 */
function activateTrap(container) {
  if (traps.has(container)) return;

  const previousFocus = document.activeElement;
  const noAutofocus = container.getAttribute('data-focus-trap') === 'no-autofocus';

  function onKeydown(e) {
    if (e.key !== 'Tab') return;
    if (trapStack[trapStack.length - 1] !== container) return;

    const focusable = getFocusable(container);
    if (!focusable.length) {
      e.preventDefault();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = /** @type {Element | null} */ (document.activeElement);
    const inside = Boolean(active && container.contains(active) && active !== container);

    if (!inside) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
      return;
    }

    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  document.addEventListener('keydown', onKeydown);

  let rafId = 0;
  const cleanup = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    document.removeEventListener('keydown', onKeydown);
    const idx = trapStack.indexOf(container);
    if (idx !== -1) trapStack.splice(idx, 1);
  };

  trapStack.push(container);
  traps.set(container, { cleanup, previousFocus });

  // Move focus into the trap
  if (!noAutofocus) {
    // Defer to next frame so the element is fully rendered
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!traps.has(container) || !container.isConnected) return;
      const autofocusTarget = container.querySelector('[autofocus]');
      if (autofocusTarget && isVisible(/** @type {HTMLElement} */ (autofocusTarget), container)) {
        /** @type {HTMLElement} */ (autofocusTarget).focus();
      } else {
        const focusable = getFocusable(container);
        if (focusable.length) focusable[0].focus();
      }
    });
  }
}

/**
 * Deactivate a focus trap and restore previous focus
 * @param {HTMLElement} container
 */
function deactivateTrap(container) {
  const state = traps.get(container);
  if (!state) return;

  state.cleanup();
  traps.delete(container);

  // Restore focus if the previous element is still in the DOM
  if (state.previousFocus && /** @type {HTMLElement} */ (state.previousFocus).isConnected) {
    /** @type {HTMLElement} */ (state.previousFocus).focus();
  }
}

/**
 * Check whether an element is rendered and visible (unlike `offsetParent !== null`,
 * this correctly includes `position: fixed` controls).
 * @param {HTMLElement} el
 * @param {HTMLElement} container
 * @returns {boolean}
 */
function isVisible(el, container) {
  if (el.hasAttribute('hidden') || el.closest('[hidden], [inert]')) return false;
  const closedDetails = el.closest('details:not([open])');
  if (closedDetails && el.closest('summary') !== closedDetails.querySelector(':scope > summary')) {
    return false;
  }
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  let parent = el.parentElement;
  while (parent && parent !== document.documentElement) {
    if (getComputedStyle(parent).display === 'none') return false;
    if (parent === container) break;
    parent = parent.parentElement;
  }
  return true;
}

/**
 * Get all focusable elements within a container
 * @param {HTMLElement} container
 * @returns {HTMLElement[]}
 */
function getFocusable(container) {
  return /** @type {HTMLElement[]} */ ([...container.querySelectorAll(FOCUSABLE)])
    .filter(el => isVisible(el, container));
}

registerInit(SELECTOR, activateTrap, {
  onRemove: (el) => {
    if (traps.has(el)) deactivateTrap(/** @type {HTMLElement} */ (el));
  },
  attributes: ['data-focus-trap'],
  onAttribute: (el) => {
    if (el.hasAttribute('data-focus-trap')) {
      activateTrap(/** @type {HTMLElement} */ (el));
    } else {
      deactivateTrap(/** @type {HTMLElement} */ (el));
    }
  },
});

export { initFocusTraps, activateTrap, deactivateTrap };
