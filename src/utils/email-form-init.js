/**
 * email-form-init: Send a contact form to the site's own inbox.
 *
 * Add `data-vb-email-form` to a form to intercept its submit and POST the
 * form's fields to /go/contact via VBService('contact'). The server
 * decides who receives the message: the page sends no recipient and no
 * template, and nothing in the markup can choose one
 * (see /docs/extensibility/service-contracts/ §/go/contact).
 *
 * The attribute is boolean. A value is ignored.
 *
 * Progressive enhancement: without JS the form falls back to its
 * native `action` (typically a server-side handler). With JS the
 * submission goes through /go/contact instead.
 *
 * With `data-validate` on the same form, the form coordinator validates
 * first and nothing is sent until the form is valid.
 *
 * @example
 *   <form action="/contact" method="POST" data-vb-email-form>
 *     <input name="name" required>
 *     <input name="email" type="email" required>
 *     <textarea name="message" required></textarea>
 *     <button type="submit">Send</button>
 *   </form>
 *
 * Events fired on the form:
 *   vb-email-form:submitting  before the request goes out
 *   vb-email-form:success     { id }                     on 2xx
 *   vb-email-form:error       { error, status?, body? }  on failure
 */

import { VBService, VBServiceError } from '../lib/vb-service.js';
import { isCoordinated } from '../lib/form-coordinated.js';

const SELECTOR = 'form[data-vb-email-form]';
const SUBMITTING = 'data-vb-email-submitting';

function collectData(form) {
  const data = {};
  for (const el of form.elements) {
    const field = /** @type {HTMLInputElement} */ (el);
    if (!field.name) continue;
    if (field.type === 'password' || field.type === 'file') continue;
    if (field.type === 'checkbox') {
      data[field.name] = field.checked;
    } else if (field.type === 'radio') {
      if (field.checked) data[field.name] = field.value;
    } else {
      data[field.name] = field.value;
    }
  }
  return data;
}

async function handleSubmit(event) {
  const form = /** @type {HTMLFormElement} */ (event.currentTarget);

  event.preventDefault();
  if (form.hasAttribute(SUBMITTING)) return; // double-click guard
  form.setAttribute(SUBMITTING, '');

  // Disable the submit button while in flight.
  const submitBtn = /** @type {HTMLButtonElement|null} */ (
    form.querySelector('button[type="submit"], button:not([type])')
  );
  const originalLabel = submitBtn?.textContent;
  if (submitBtn) {
    submitBtn.disabled = true;
    if (form.dataset.vbEmailLoadingLabel) {
      submitBtn.textContent = form.dataset.vbEmailLoadingLabel;
    }
  }

  form.dispatchEvent(new CustomEvent('vb-email-form:submitting', {
    bubbles: true, composed: true, detail: {},
  }));

  // The fields are the whole request. The server chooses the recipient
  // and the template; a field named `to` is just another field to it.
  const data = collectData(form);

  try {
    // An empty path posts to the role itself: /go/contact, no trailing slash.
    const contact = new VBService('contact');
    const response = await contact.post('', data);
    form.dispatchEvent(new CustomEvent('vb-email-form:success', {
      bubbles: true, composed: true, detail: { id: response?.id },
    }));
    // Reset on success unless the form opted out.
    if (!form.hasAttribute('data-vb-email-no-reset')) form.reset();
    showStatus(form, 'success');
  } catch (err) {
    const detail = { error: err };
    if (err instanceof VBServiceError) {
      detail.status = err.status;
      detail.body = err.body;
    }
    form.dispatchEvent(new CustomEvent('vb-email-form:error', {
      bubbles: true, composed: true, detail,
    }));
    showStatus(form, 'error', fieldMessages(err));
  } finally {
    form.removeAttribute(SUBMITTING);
    if (submitBtn) {
      submitBtn.disabled = false;
      if (originalLabel) submitBtn.textContent = originalLabel;
    }
  }
}

/**
 * What the server said is wrong with the fields, if it said. /go/contact
 * answers an invalid form with RFC 9457 problem details: one
 * `{ detail, pointer }` per field in `errors`. Without these the visitor
 * would only be told to try again, which never fixes a refused address.
 *
 * @param {unknown} err
 * @returns {string[]}
 */
function fieldMessages(err) {
  const body = err instanceof VBServiceError ? /** @type {any} */ (err.body) : null;
  if (!body || typeof body !== 'object' || !Array.isArray(body.errors)) return [];
  return body.errors
    .map((entry) => (typeof entry?.detail === 'string' ? entry.detail.trim() : ''))
    .filter(Boolean);
}

/**
 * Show a status message inside [data-vb-email-status] if present.
 * @param {HTMLFormElement} form
 * @param {'success'|'error'} kind
 * @param {string[]} [details] - Field messages from the server; they replace the generic error text
 */
function showStatus(form, kind, details = []) {
  const target = /** @type {HTMLElement|null} */ (form.querySelector('[data-vb-email-status]'));
  if (!target) return;
  const successMsg = form.dataset.vbEmailSuccess || 'Sent. Thank you.';
  const errorMsg = details.length
    ? details.join(' ')
    : form.dataset.vbEmailError || 'Sorry, the message could not be sent. Try again.';
  target.dataset.state = kind;
  target.textContent = kind === 'success' ? successMsg : errorMsg;
}

function enhance(form) {
  if (form.hasAttribute('data-vb-email-form-init')) return;
  form.setAttribute('data-vb-email-form-init', '');

  // A form the coordinator gates (data-validate or data-submit) is
  // validated there first. Its event mode hands a valid submission over as
  // vb:submit, after validation and vb:beforesubmit (bot protection), in
  // whichever order the scripts loaded. This utility is the one sender:
  // its own guard below stops a second send while one is pending, and an
  // authored data-submit is replaced, because the coordinator must not
  // send the form as well.
  if (isCoordinated(form)) {
    const authored = form.getAttribute('data-submit');
    if (authored && authored !== 'event') {
      console.warn(
        `[email-form] data-submit="${authored}" is replaced by "event" on a data-vb-email-form form: its fields go to the contact service, so the form coordinator must not send them too.`,
        form,
      );
    }
    form.dataset.submit = 'event';
  }

  form.addEventListener('submit', (event) => {
    // On a form the coordinator has enhanced, this event is the
    // coordinator's: it cancels it, validates, and fires vb:submit.
    if (form.hasAttribute('data-vb-enhanced')) return;
    handleSubmit(event);
  });
  form.addEventListener('vb:submit', handleSubmit);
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

export { initAll as initEmailForm };
