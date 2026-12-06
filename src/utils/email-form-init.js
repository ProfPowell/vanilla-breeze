/**
 * email-form-init: Send a contact form to the site's own inbox.
 *
 * Add `data-vb-email-form` to a form whose `action` is the contact
 * service (`/go/contact`). Without script the browser posts the form
 * there, and the service answers with a page. With script the form
 * coordinator sends it and shows the result in the form: this utility is
 * an adapter that tells the coordinator where the service is.
 *
 * The server decides who receives the message: the page sends no recipient
 * and no template, and nothing in the markup can choose one
 * (see /docs/extensibility/service-contracts/ §/go/contact).
 *
 * The attribute is boolean. A value is ignored.
 *
 * What the utility does:
 *  - sets `data-submit="fetch"` and `data-response="json"` on the form, so
 *    the coordinator validates (with `data-validate`), sends, and shows the
 *    outcome: `[data-form-success]` or a generated message, the server's
 *    field messages at their fields, and `[data-form-error]`;
 *  - on `vb:request`, replaces the request with a JSON POST to
 *    `VBService.resolve('contact')`, carrying the form's text fields and
 *    the configured service headers;
 *  - on `vb:response`, fires its own events, and resets the form after a
 *    success unless `data-vb-email-no-reset` is present.
 *
 * @example
 *   <form action="/go/contact" method="post" data-vb-email-form data-validate>
 *     <form-field><label for="n">Name</label><input id="n" name="name" required><output class="error"></output></form-field>
 *     <form-field><label for="e">Email</label><input id="e" name="email" type="email" required><output class="error"></output></form-field>
 *     <form-field><label for="m">Message</label><textarea id="m" name="message" required></textarea><output class="error"></output></form-field>
 *     <button type="submit" data-loading="Sending">Send</button>
 *   </form>
 *
 * Events fired on the form (they bubble):
 *   vb-email-form:submitting  the request is about to go out
 *   vb-email-form:success     { id }                       the service took the message
 *   vb-email-form:error       { status, body, outcome }    anything else: `status` is 0
 *                             when no answer arrived, `body` the parsed JSON (or the
 *                             text), `outcome` the coordinator's name for what happened
 */

import { VBService } from '../lib/vb-service.js';
import { claim, textFields, serviceRequest } from '../lib/service-form.js';

const SELECTOR = 'form[data-vb-email-form]';
const NAME = 'email-form';

/**
 * @param {HTMLFormElement} form
 * @param {string} type
 * @param {unknown} detail
 */
function emit(form, type, detail) {
  form.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
}

function enhance(form) {
  if (form.hasAttribute('data-vb-email-form-init')) return;
  form.setAttribute('data-vb-email-form-init', '');

  // The coordinator is the one sender. Fetch mode sends, and the service
  // answers with JSON: its errors are RFC 9457 problems, which the
  // coordinator puts at their fields.
  claim(form, 'data-submit', 'fetch', 'the form coordinator sends its fields to the contact service.', NAME, 'data-vb-email-form');
  claim(form, 'data-response', 'json', 'the contact service answers with JSON.', NAME, 'data-vb-email-form');

  form.addEventListener('vb:request', (event) => {
    const detail = /** @type {CustomEvent} */ (event).detail;
    if (detail.form !== form) return;
    // The fields are the whole request. The server chooses the recipient
    // and the template; a field named `to` is just another field to it.
    detail.request = serviceRequest(detail.request, VBService.resolve('contact'), textFields(form, detail.submitter));
    emit(form, 'vb-email-form:submitting', {});
  });

  form.addEventListener('vb:response', (event) => {
    const { form: target, response, outcome, data, text } = /** @type {CustomEvent} */ (event).detail;
    if (target !== form) return;
    if (outcome === 'success' || outcome === 'redirect') {
      emit(form, 'vb-email-form:success', { id: /** @type {any} */ (data)?.id });
      // Reset on success unless the form opted out. The coordinator shows
      // its success message afterwards, and a reset leaves that in place.
      if (outcome === 'success' && !form.hasAttribute('data-vb-email-no-reset')) form.reset();
      return;
    }
    emit(form, 'vb-email-form:error', { status: response?.status ?? 0, body: data ?? text, outcome });
  });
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
