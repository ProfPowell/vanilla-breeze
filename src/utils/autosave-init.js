/**
 * autosave-init: Form draft persistence
 *
 * Saves form data through VBStore (localStorage key `vb:autosave:{key}`,
 * envelope `{ data, timestamp }`) on input, restores it on page load, and
 * deletes drafts older than 24 hours instead of restoring them.
 *
 * The draft is deleted when a submission is accepted, or the form is
 * reset. It is not deleted on the submit event itself: a submission that
 * validation stops, that fails, or that is never answered keeps it, so a
 * failure never costs the user what they typed. "Accepted" means one of:
 *   - a native submission that goes ahead (the page is leaving);
 *   - `data-success` appearing on the form: the form coordinator's fetch
 *     mode sets it on a success or a redirect, and your own code can too;
 *   - `vb-email-form:success` or `vb-newsletter-form:success`.
 *
 * Never stored, never restored (shared filter, src/utils/_persist-filter.js):
 * password/hidden/file inputs, buttons, autocomplete="off", secret
 * autocomplete tokens (cc-number, cc-csc, cc-exp*, one-time-code,
 * new-password, current-password) and anything marked data-autosave-ignore
 * (or inside a [data-autosave-ignore] container). Restore also skips
 * readonly and disabled controls.
 *
 * @attr {string} data-autosave - Storage key. When empty, derived from form.method + form.action.
 * @attr {string} data-autosave-retain - Space-separated allowlist of field names to persist.
 * @attr {string} data-label-restored - Announcement after a draft is restored (default "Draft restored").
 * @attr {boolean} data-autosave-ignore - On a control or container: never persist it.
 *
 * @fires autosave:restore - On the form after a draft was applied. detail: { key, fields } (restored field names).
 *
 * @example
 *   <form data-autosave="contact-form">…</form>
 *   <form action="/contact" method="post" data-autosave>…</form>
 *   <form data-autosave="checkout" data-autosave-retain="name email">…</form>
 */

import { VBStore } from '../lib/vb-store.js';
import { registerInit } from './_init-registry.js';
import { isPersistable } from './_persist-filter.js';
import { listedElements } from '../lib/listed-elements.js';

const SELECTOR = 'form[data-autosave]';
const STORAGE_NS = 'autosave';
const DEBOUNCE_MS = 500;
const EXPIRY_MS = 24 * 60 * 60 * 1000; // 24 hours

/** Forms actually wired by this module (the attribute flag survives cloning). */
/** @type {WeakSet<HTMLFormElement>} */
const wired = new WeakSet();

/**
 * Resolve the storage key for a form.
 * Explicit `data-autosave="key"` wins. Empty/boolean falls back to method + action.
 * @param {HTMLFormElement} form
 * @returns {string}
 */
function getStorageKey(form) {
  const explicit = form.dataset.autosave;
  if (typeof explicit === 'string' && explicit.trim() !== '') {
    return explicit.trim();
  }
  const method = (form.method || 'get').toLowerCase();
  const action = form.action || (typeof location !== 'undefined' ? location.href : '');
  return `${method} ${action}`;
}

/**
 * Parse `data-autosave-retain` into a Set of allowed field names.
 * Returns null when no allowlist is configured (persist all named fields).
 * @param {HTMLFormElement} form
 * @returns {Set<string>|null}
 */
function getRetainSet(form) {
  const raw = form.dataset.autosaveRetain;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  return new Set(trimmed.split(/\s+/));
}

/**
 * Enhance a form with autosave behavior
 * @param {HTMLFormElement} form
 */
function enhanceForm(form) {
  if (wired.has(form)) return;
  wired.add(form);
  form.setAttribute('data-autosave-init', '');

  const key = getStorageKey(form);
  const retain = getRetainSet(form);
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let saveTimer;

  /**
   * Named, persistable controls the allowlist accepts.
   * @returns {any[]}
   */
  function fields() {
    return listedElements(form).filter((el) => {
      const name = /** @type {any} */ (el).name;
      return name && (retain === null || retain.has(name)) && isPersistable(el);
    });
  }

  /**
   * Collect saveable form data. Checkboxes are stored per name as an array
   * of checked values, so a group sharing one name round-trips.
   * @returns {Record<string, string | string[]>}
   */
  function collectData() {
    /** @type {Record<string, string | string[]>} */
    const data = {};
    for (const field of fields()) {
      if (field.disabled) continue; // not submitted, and restore skips it
      const { name } = field;
      if (field.type === 'checkbox') {
        const list = /** @type {string[]} */ (Array.isArray(data[name]) ? data[name] : (data[name] = []));
        if (field.checked) list.push(field.value);
      } else if (field.type === 'radio') {
        if (field.checked) data[name] = field.value;
      } else if (field instanceof HTMLSelectElement && field.multiple) {
        data[name] = Array.from(field.selectedOptions).map((o) => o.value);
      } else if (typeof field.value === 'string') {
        data[name] = field.value;
      }
    }
    return data;
  }

  function save() {
    saveTimer = undefined;
    VBStore.set(STORAGE_NS, key, collectData()).catch(() => { /* ignore */ });
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, DEBOUNCE_MS);
  }

  function cancelSave() {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }

  /**
   * Apply the stored draft. Writable, persistable controls only, and only
   * those the draft changes: a control that already says what the draft
   * says is left alone, so it gets no event and is not counted as restored.
   * (A page that comes back with the user's input in it and the server's
   * messages beside it keeps both: an input event would take a field's
   * message away.)
   * @returns {Promise<any[]>} The controls that were changed
   */
  async function restore() {
    /** @type {Record<string, string | string[]> | null} */
    let data = null;
    try {
      data = /** @type {Record<string, string | string[]> | null} */ (
        await VBStore.get(STORAGE_NS, key, { maxAge: EXPIRY_MS })
      );
    } catch {
      return [];
    }
    if (!data || typeof data !== 'object') {
      // Missing, unreadable or older than 24h: make sure nothing lingers.
      VBStore.remove(STORAGE_NS, key).catch(() => { /* ignore */ });
      return [];
    }

    const touched = [];
    for (const field of fields()) {
      if (!Object.hasOwn(data, field.name)) continue;
      if (field.disabled || field.readOnly) continue;
      const value = data[field.name];
      const values = Array.isArray(value) ? value : [value];
      if (field.type === 'checkbox' || field.type === 'radio') {
        const checked = field.type === 'checkbox' ? values.includes(field.value) : field.value === value;
        if (field.checked === checked) continue;
        field.checked = checked;
      } else if (field instanceof HTMLSelectElement && field.multiple) {
        let changed = false;
        for (const opt of field.options) {
          const selected = values.includes(opt.value);
          if (opt.selected !== selected) changed = true;
          opt.selected = selected;
        }
        if (!changed) continue;
      } else if (typeof value === 'string') {
        if (field.value === value) continue;
        field.value = value;
      } else {
        continue;
      }
      touched.push(field);
    }
    return touched;
  }

  function clear() {
    cancelSave();
    VBStore.remove(STORAGE_NS, key).catch(() => { /* ignore */ });
  }

  /**
   * Announce the restore: through the page's <toast-msg> stack when that
   * component is registered, otherwise through a polite status region
   * appended to the form so screen-reader users still learn that fields
   * were pre-filled.
   */
  function notifyRestored() {
    const message = form.dataset.labelRestored || 'Draft restored';
    if (customElements.get('toast-msg')) {
      let host = /** @type {any} */ (document.querySelector('toast-msg'));
      if (!host) {
        host = document.createElement('toast-msg');
        document.body.appendChild(host);
      }
      if (typeof host.show === 'function') {
        host.show({ message, variant: 'info', duration: 3000, source: 'autosave' });
        return;
      }
    }
    let status = /** @type {HTMLElement|null} */ (form.querySelector(':scope > [data-autosave-status]'));
    if (!status) {
      status = document.createElement('span');
      status.className = 'visually-hidden';
      status.setAttribute('role', 'status');
      status.setAttribute('data-autosave-status', '');
      form.append(status);
    }
    status.textContent = '';
    const region = status;
    requestAnimationFrame(() => { region.textContent = message; });
  }

  // Restore on init (async: listeners are wired immediately). Not into a
  // form the server has just rendered in answer to a submission, which the
  // form coordinator marks data-vb-rerendered: that form is the server's
  // answer. It holds what the server made of the data and what it said
  // about it, or it is the fresh form that follows an acceptance, and the
  // draft is older than either.
  const answered = form.hasAttribute('data-vb-rerendered');
  (answered ? Promise.resolve([]) : restore()).then((touched) => {
    if (!touched.length) return;
    notifyRestored();
    // Let other enhancements (count, grow, show-when) catch up.
    for (const el of touched) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // The events above schedule a save of the same data; it is harmless but
    // unnecessary.
    cancelSave();
    form.dispatchEvent(new CustomEvent('autosave:restore', {
      bubbles: true,
      detail: { key, fields: [...new Set(touched.map((el) => el.name))] },
    }));
  }).catch(() => { /* ignore */ });

  form.addEventListener('input', scheduleSave);
  form.addEventListener('change', scheduleSave);

  // A submission that goes ahead: write the save that typing has scheduled
  // now, before the request. The answer can arrive within the half second
  // the save waits, and what is then in the store is all that survives a
  // refusal or a redirect back: it has to hold the last words too.
  form.addEventListener('vb:beforesubmit', () => {
    if (saveTimer === undefined) return;
    clearTimeout(saveTimer);
    save();
  });

  // Submit: the draft is dropped only once the submission is accepted. The
  // submit event alone says nothing: validation may stop it, the request
  // may fail, or the server may never answer, and then the draft is all
  // that is left of the user's work.

  // 1. A native submission that goes ahead. Whether a listener cancelled
  //    the event is only known once it has finished dispatching.
  form.addEventListener('submit', (event) => {
    setTimeout(() => {
      if (!event.defaultPrevented) clear();
    }, 0);
  });

  // 2. The form is marked data-success: fetch mode's success or redirect,
  //    or any other code that sends the form and marks it.
  new MutationObserver(() => {
    if (form.hasAttribute('data-success')) clear();
  }).observe(form, { attributes: true, attributeFilter: ['data-success'] });

  // 3. The email and newsletter forms send through a service and report
  //    with their own events.
  form.addEventListener('vb-email-form:success', clear);
  form.addEventListener('vb-newsletter-form:success', clear);

  // Reset: cancel the pending save now; drop the draft once the reset has
  // actually happened (a cancelled reset keeps it).
  form.addEventListener('reset', (event) => {
    cancelSave();
    setTimeout(() => {
      if (!event.defaultPrevented) clear();
    }, 0);
  });
}

/**
 * Initialize autosave within a root
 * @param {Element|Document} root
 */
function initAutosave(root = document) {
  root.querySelectorAll(SELECTOR).forEach((form) => enhanceForm(/** @type {HTMLFormElement} */ (form)));
}

registerInit(SELECTOR, enhanceForm);

export { initAutosave };
