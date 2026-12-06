/**
 * newsletter-form-init: Wire newsletter signup forms to /go/newsletter.
 *
 * Add `data-vb-newsletter-form` to a form:
 *
 *   data-vb-newsletter-form              → POST /go/newsletter/subscribe
 *   data-vb-newsletter-form="subscribe"  → POST /go/newsletter/subscribe
 *   data-vb-newsletter-form="unsubscribe"→ POST /go/newsletter/unsubscribe
 *   data-vb-newsletter-form="preferences"→ load on focus/blur of the email
 *                                          field; submit posts subscribe +
 *                                          unsubscribe deltas in one go.
 *
 * The email comes from the field named `email`. Lists come from either:
 *   1. Checkbox inputs named `lists` (each value is a list id), OR
 *   2. A `data-vb-newsletter-lists` attribute with comma-separated ids
 *      (used when there's a single hidden default list, e.g. just the
 *      "release-notes" list with no UI).
 *
 * Subscribe and unsubscribe run on the form coordinator. Give the form
 * the service route as its `action` (`/go/newsletter/subscribe`): without
 * script the browser posts it there, and the service answers with a page.
 * With script this utility is an adapter. It sets `method="post"`,
 * `data-submit="fetch"` and `data-response="json"`, replaces the request
 * on `vb:request` with a JSON POST of `{ email, lists }` to the service
 * (with the configured service headers, and a `data-header` the form
 * promotes when the service is on the page's own origin), and the
 * coordinator does the rest: validation (with `data-validate`), the one
 * request, the success message (`[data-form-success]` or a generated
 * one), and the server's messages about the address and the lists. A
 * subscribe form is reset after a success unless
 * `data-vb-newsletter-no-reset` is present.
 *
 * Preferences mode sends two requests of its own (what was newly checked,
 * what was newly unchecked) and reports in `[data-vb-newsletter-status]`,
 * which gets the message and a `data-state` attribute for CSS hooks.
 *
 * Events:
 *   vb-newsletter-form:submitting      { mode }
 *   vb-newsletter-form:success         { mode, lists, response }
 *   vb-newsletter-form:error           { mode, status, body, outcome, timedOut }
 *                                      (preferences mode: { mode, error, status?, body? })
 *   vb-newsletter-form:preferences     { email, subscriptions, available }
 *
 * Spec: /docs/extensibility/service-contracts/ §/go/newsletter
 */

import { VBService, VBServiceError } from '../lib/vb-service.js';
import { claim, claimPost, warnRetired, toService } from '../lib/service-form.js';

const SELECTOR = 'form[data-vb-newsletter-form]';
const NAME = 'newsletter-form';
const MARKER = 'data-vb-newsletter-form';
const SUBMITTING = 'data-vb-newsletter-submitting';
const VALID_MODES = ['subscribe', 'unsubscribe', 'preferences'];

function getMode(form) {
  const raw = (form.getAttribute('data-vb-newsletter-form') || 'subscribe').trim();
  return VALID_MODES.includes(raw) ? raw : 'subscribe';
}

/** The list ids in data-vb-newsletter-lists: what is sent when no `lists` box is checked. */
function defaultLists(form) {
  return (form.getAttribute('data-vb-newsletter-lists') || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * @param {HTMLFormElement} form
 * @param {string} type
 * @param {unknown} detail
 */
function emit(form, type, detail) {
  form.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
}

// ── Subscribe and unsubscribe: an adapter on the form coordinator ───

/**
 * @param {HTMLFormElement} form
 * @param {'subscribe' | 'unsubscribe'} mode
 */
function adapt(form, mode) {
  // What an earlier version read in these two modes, each with what the
  // coordinator reads now. The names are put together here so that the
  // list of attributes the library knows does not go on naming them.
  warnRetired(form, NAME, 'data-vb-newsletter-', {
    subscribed: 'the text of [data-form-success] in the form, or data-message-success on the form',
    unsubscribed: 'the text of [data-form-success] in the form, or data-message-success on the form',
    error: 'the text of [data-form-error] in the form, or data-message-network on the form',
    'loading-label': 'data-loading on the submit button',
  }, '[data-form-success] and [data-form-error] in the form');

  // The coordinator is the one sender. Fetch mode sends, and the service
  // answers with JSON: its errors are RFC 9457 problems, which the
  // coordinator shows with the address and the lists.
  claimPost(form, 'the newsletter service', NAME, MARKER);
  claim(form, 'data-submit', 'fetch', 'the form coordinator sends its fields to the newsletter service.', NAME, MARKER);
  claim(form, 'data-response', 'json', 'the newsletter service answers with JSON.', NAME, MARKER);

  /** What the last request asked for, for the success event. */
  /** @type {string[]} */
  let asked = [];

  form.addEventListener('vb:request', (event) => {
    const detail = /** @type {CustomEvent} */ (event).detail;
    if (detail.form !== form) return;
    const sending = toService(detail, `${VBService.resolve('newsletter')}/${mode}`, NAME);
    const { fields } = sending;
    const email = typeof fields.email === 'string' ? fields.email.trim() : '';
    const checked = /** @type {string[]} */ ([]).concat(fields.lists ?? []);
    asked = checked.length ? checked : defaultLists(form);
    // An empty address, and no list, are for the service to refuse: it
    // says which field is wrong, and the coordinator shows it there.
    detail.request = sending.request({ email, lists: asked });
    emit(form, 'vb-newsletter-form:submitting', { mode });
  });

  form.addEventListener('vb:response', (event) => {
    const { form: target, response, outcome, data, text, timedOut } = /** @type {CustomEvent} */ (event).detail;
    if (target !== form) return;
    if (outcome === 'success' || outcome === 'redirect') {
      emit(form, 'vb-newsletter-form:success', { mode, lists: asked, response: data ?? null });
      // A new subscriber's form starts again. Someone who is leaving lists
      // may have more to leave, so that form keeps what it holds.
      if (outcome === 'success' && mode === 'subscribe' && !form.hasAttribute('data-vb-newsletter-no-reset')) form.reset();
      return;
    }
    emit(form, 'vb-newsletter-form:error', { mode, status: response?.status ?? 0, body: data ?? text, outcome, timedOut: timedOut === true });
  });
}

// ── Preferences: two requests of its own ────────────────────────────

function emailField(form) {
  return /** @type {HTMLInputElement|null} */ (form.querySelector('input[name="email"]'));
}

function showStatus(form, kind, msg) {
  const target = /** @type {HTMLElement|null} */ (form.querySelector('[data-vb-newsletter-status]'));
  if (!target) return;
  target.dataset.state = kind;
  target.textContent = msg;
}

function setSubmitState(form, busy) {
  const submitBtn = /** @type {HTMLButtonElement|null} */ (
    form.querySelector('button[type="submit"], button:not([type])')
  );
  if (!submitBtn) return undefined;
  if (busy) {
    submitBtn.dataset.vbNewsletterPrevLabel = submitBtn.textContent || '';
    submitBtn.disabled = true;
    if (form.dataset.vbNewsletterLoadingLabel) {
      submitBtn.textContent = form.dataset.vbNewsletterLoadingLabel;
    }
  } else {
    submitBtn.disabled = false;
    if (submitBtn.dataset.vbNewsletterPrevLabel != null) {
      submitBtn.textContent = submitBtn.dataset.vbNewsletterPrevLabel;
      delete submitBtn.dataset.vbNewsletterPrevLabel;
    }
  }
}

async function callNewsletter(method, path, body) {
  const svc = new VBService('newsletter');
  if (method === 'POST') return svc.post(path, body);
  if (method === 'GET') return svc.get(path, body);
  throw new Error(`unsupported method ${method}`);
}

async function loadPreferences(form, email) {
  if (!email) return;
  try {
    const response = /** @type {{subscriptions: string[], available: string[]}|null} */ (
      await callNewsletter('GET', '/preferences', { email })
    );
    if (!response) return;
    const subs = new Set(response.subscriptions || []);
    for (const cb of form.querySelectorAll('input[type="checkbox"][name="lists"]')) {
      const input = /** @type {HTMLInputElement} */ (cb);
      input.checked = subs.has(input.value);
    }
    emit(form, 'vb-newsletter-form:preferences', { email, subscriptions: response.subscriptions, available: response.available });
  } catch (err) {
    if (err instanceof VBServiceError && err.status === 404) return; // no record yet — fine
    console.warn('[newsletter-form] preferences fetch failed', err);
  }
}

/**
 * Preferences mode submits a *delta*: subscribe to anything newly checked
 * and unsubscribe from anything newly unchecked. We compare against the
 * snapshot taken on load (stored on the form).
 */
function snapshotChecked(form) {
  return new Set(
    [...form.querySelectorAll('input[type="checkbox"][name="lists"]')]
      .filter(cb => /** @type {HTMLInputElement} */ (cb).checked)
      .map(cb => /** @type {HTMLInputElement} */ (cb).value),
  );
}

async function submitPreferencesDelta(form, email) {
  const snapshot = form.__vbNewsletterSnapshot ?? new Set();
  const current = snapshotChecked(form);
  const subscribe = [...current].filter(id => !snapshot.has(id));
  const unsubscribe = [...snapshot].filter(id => !current.has(id));

  const responses = {};
  if (subscribe.length) {
    responses.subscribe = await callNewsletter('POST', '/subscribe', { email, lists: subscribe });
  }
  if (unsubscribe.length) {
    responses.unsubscribe = await callNewsletter('POST', '/unsubscribe', { email, lists: unsubscribe });
  }
  form.__vbNewsletterSnapshot = snapshotChecked(form);
  return responses;
}

async function savePreferences(event) {
  const form = /** @type {HTMLFormElement} */ (event.currentTarget);
  const mode = 'preferences';
  const email = emailField(form)?.value?.trim();

  event.preventDefault();
  if (!email) {
    showStatus(form, 'error', 'Email is required.');
    return;
  }
  if (form.hasAttribute(SUBMITTING)) return;
  form.setAttribute(SUBMITTING, '');
  setSubmitState(form, true);

  emit(form, 'vb-newsletter-form:submitting', { mode });

  try {
    const response = await submitPreferencesDelta(form, email);
    emit(form, 'vb-newsletter-form:success', { mode, lists: [...snapshotChecked(form)], response });
    showStatus(form, 'success', form.dataset.vbNewsletterSaved || 'Preferences saved.');
  } catch (err) {
    const detail = { mode, error: err };
    if (err instanceof VBServiceError) {
      detail.status = err.status;
      detail.body = err.body;
    }
    emit(form, 'vb-newsletter-form:error', detail);
    showStatus(form, 'error', form.dataset.vbNewsletterError || 'Sorry, that did not work. Try again.');
  } finally {
    form.removeAttribute(SUBMITTING);
    setSubmitState(form, false);
  }
}

/** @param {HTMLFormElement} form */
function preferences(form) {
  // The coordinator gates the form: it validates, and its event mode hands
  // a valid submission over as vb:submit, after vb:beforesubmit, in
  // whichever order the scripts loaded. This utility is the one sender:
  // its own guard stops a second send while one is pending, and an
  // authored data-submit is replaced, because the coordinator must not
  // send the form as well.
  claim(form, 'data-submit', 'event', 'its changes go to the newsletter service as two requests of the utility\'s own.', NAME, MARKER);

  form.addEventListener('submit', (event) => {
    // On a form the coordinator has enhanced, this event is the
    // coordinator's: it cancels it, validates, and fires vb:submit.
    if (form.hasAttribute('data-vb-enhanced')) return;
    savePreferences(event);
  });
  form.addEventListener('vb:submit', savePreferences);

  // Load existing subscriptions when the email field commits (blur).
  // Snapshot the checkbox state so submit can compute a delta.
  const email = emailField(form);
  if (email) {
    const onCommit = async () => {
      const value = email.value.trim();
      if (!value) return;
      await loadPreferences(form, value);
      /** @type {any} */ (form).__vbNewsletterSnapshot = snapshotChecked(form);
    };
    email.addEventListener('change', onCommit);
    email.addEventListener('blur', onCommit);
  }
}

/**
 * Forms this utility has set up. Known by element, not by the marker
 * attribute: a copy of such a form carries the attribute and none of the
 * listeners.
 * @type {WeakSet<HTMLFormElement>}
 */
const ADAPTED = new WeakSet();

/** @param {HTMLFormElement} form */
function enhance(form) {
  if (ADAPTED.has(form)) return;
  ADAPTED.add(form);
  form.setAttribute('data-vb-newsletter-form-init', '');

  const mode = getMode(form);
  if (mode === 'preferences') preferences(form);
  else adapt(form, /** @type {'subscribe' | 'unsubscribe'} */ (mode));
}

function initAll(root = document) {
  for (const form of root.querySelectorAll(SELECTOR)) {
    enhance(/** @type {HTMLFormElement} */ (form));
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initAll());
} else {
  initAll();
}

const observer = new MutationObserver((mutations) => {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = /** @type {Element} */ (node);
      if (el.matches?.(SELECTOR)) enhance(/** @type {HTMLFormElement} */ (el));
      el.querySelectorAll?.(SELECTOR).forEach(f => enhance(/** @type {HTMLFormElement} */ (f)));
    }
  }
});
observer.observe(document.documentElement, { childList: true, subtree: true });

export { initAll as initNewsletterForm };
