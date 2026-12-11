/**
 * _init-registry: Shared MutationObserver + DOMContentLoaded handler
 *
 * Instead of each utility spinning up its own document-level MutationObserver,
 * they register a selector + enhance callback (plus optional removal and
 * attribute-change callbacks) here. One shared childList observer (and one
 * lazy attribute observer when needed) walks mutations and dispatches to
 * every registered enhancer.
 *
 * @example
 * import { registerInit } from './_init-registry.js';
 * registerInit('input[data-mask]', enhanceMask);
 *
 * @example With removal / attribute hooks
 * registerInit('[data-focus-trap]', activateTrap, {
 *   onRemove: deactivateTrap,
 *   attributes: ['data-focus-trap'],
 *   onAttribute: (el) => el.hasAttribute('data-focus-trap') ? activateTrap(el) : deactivateTrap(el),
 * });
 */

import { listedElements } from '../lib/listed-elements.js';

/**
 * @typedef {object} InitOptions
 * @property {(el: Element) => void} [onRemove] - Called for matching elements removed from the DOM
 * @property {string[]} [attributes] - Document-wide attribute names to observe
 * @property {(el: Element, attrName: string) => void} [onAttribute] - Called when a watched attribute changes on an Element
 */

/** @type {Array<{ selector: string, enhanceFn: (el: Element) => void, onRemove: ((el: Element) => void) | null }>} */
const entries = [];
/** @type {Map<string, Set<(el: Element, attrName: string) => void>>} */
const attrHandlers = new Map();

/** @type {MutationObserver | null} */
let childObserver = null;
/** @type {MutationObserver | null} */
let attrObserver = null;
let hasRemoveHandlers = false;
let domReady = false;
let domReadyListenerAttached = false;

function runEnhancers(root) {
  for (const { selector, enhanceFn } of entries) {
    root.querySelectorAll(selector).forEach(enhanceFn);
  }
}

function processAddedNode(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = /** @type {Element} */ (node);
  for (const { selector, enhanceFn } of entries) {
    if (el.matches?.(selector)) enhanceFn(el);
    el.querySelectorAll?.(selector).forEach(enhanceFn);
  }
}

function processRemovedNode(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = /** @type {Element} */ (node);
  for (const { selector, onRemove } of entries) {
    if (!onRemove) continue;
    if (el.matches?.(selector)) onRemove(el);
    el.querySelectorAll?.(selector).forEach(onRemove);
  }
}

function ensureChildObserver() {
  if (childObserver || typeof MutationObserver === 'undefined' || !document.documentElement) return;
  childObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        processAddedNode(node);
      }
      if (hasRemoveHandlers) {
        for (const node of mutation.removedNodes) {
          processRemovedNode(node);
        }
      }
    }
  });
  childObserver.observe(document.documentElement, { childList: true, subtree: true });
}

function syncAttrObserver() {
  if (typeof MutationObserver === 'undefined' || !document.documentElement) return;
  const attributeFilter = [...attrHandlers.keys()];
  if (attributeFilter.length === 0) return;

  if (!attrObserver) {
    attrObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type !== 'attributes' || !mutation.attributeName) continue;
        const target = mutation.target;
        if (target.nodeType !== Node.ELEMENT_NODE) continue;
        const handlers = attrHandlers.get(mutation.attributeName);
        if (!handlers) continue;
        const el = /** @type {Element} */ (target);
        for (const fn of handlers) {
          fn(el, mutation.attributeName);
        }
      }
    });
  } else {
    attrObserver.disconnect();
  }

  attrObserver.observe(document.documentElement, {
    attributes: true,
    subtree: true,
    attributeFilter,
  });
}

function onReady() {
  if (domReady) return;
  domReady = true;
  runEnhancers(document);
}

/**
 * Register a selector + enhance function pair (with optional removal and
 * attribute-mutation callbacks) on the shared document observer.
 *
 * @param {string} selector - CSS selector to match
 * @param {Function} enhanceFn - Called for each matching element
 * @param {InitOptions} [options]
 */
export function registerInit(selector, enhanceFn, options) {
  if (typeof document === 'undefined' || !document.documentElement) return;

  const onRemove = options?.onRemove ?? null;
  if (onRemove) hasRemoveHandlers = true;

  entries.push({
    selector,
    enhanceFn: /** @type {(el: Element) => void} */ (enhanceFn),
    onRemove,
  });

  ensureChildObserver();

  if (options?.attributes?.length && typeof options.onAttribute === 'function') {
    let addedNewAttr = false;
    for (const attr of options.attributes) {
      let set = attrHandlers.get(attr);
      if (!set) {
        set = new Set();
        attrHandlers.set(attr, set);
        addedNewAttr = true;
      }
      set.add(options.onAttribute);
    }
    if (addedNewAttr || !attrObserver) {
      syncAttrObserver();
    }
  }

  // If DOM is already ready, scan immediately for this selector
  if (domReady || document.readyState !== 'loading') {
    domReady = true;
    document.querySelectorAll(selector).forEach(/** @type {any} */ (enhanceFn));
  } else if (!domReadyListenerAttached) {
    domReadyListenerAttached = true;
    document.addEventListener('DOMContentLoaded', onReady, { once: true });
  }
}

/** @type {WeakMap<Element, Set<Function>>} */
const resetHandlers = new WeakMap();
let resetListening = false;

/**
 * Run `fn` after the form that owns `el` is reset.
 *
 * The `reset` event fires BEFORE the browser restores default values, so
 * enhancers that mirror a control's value (fills, bubbles, swatches, counts,
 * conditional sections) re-read it one task later, when the reset is done.
 * A cancelled reset (preventDefault) runs nothing. Works for controls inside
 * the form and for controls associated through the `form` attribute.
 * One document-level listener serves every registration; handlers are held
 * in a WeakMap, so removed elements are collected.
 *
 * @example
 * import { onFormReset } from './_init-registry.js';
 * onFormReset(input, () => sync(input));
 *
 * @param {Element} el - The enhanced control (or a wrapper inside the form)
 * @param {Function} fn - Called with `el` after the reset has been applied
 */
export function onFormReset(el, fn) {
  if (typeof document === 'undefined') return;
  let set = resetHandlers.get(el);
  if (!set) resetHandlers.set(el, set = new Set());
  set.add(fn);
  if (resetListening) return;
  resetListening = true;
  document.addEventListener('reset', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    setTimeout(() => {
      if (event.defaultPrevented) return;
      const seen = new Set();
      const candidates = [...form.querySelectorAll('*'), ...listedElements(form)];
      for (const node of candidates) {
        if (seen.has(node)) continue;
        seen.add(node);
        const handlers = resetHandlers.get(node);
        if (handlers) for (const handler of handlers) handler(node);
      }
    }, 0);
  }, true);
}
