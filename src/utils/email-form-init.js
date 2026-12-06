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
 *  - sets `method="post"`, `data-submit="fetch"` and `data-response="json"`
 *    on the form, so the coordinator validates (with `data-validate`),
 *    sends, and shows the outcome: `[data-form-success]` or a generated
 *    message, the server's field messages at their fields, and
 *    `[data-form-error]`;
 *  - on `vb:request`, replaces the request with a JSON POST to
 *    `VBService.resolve('contact')`, carrying what a urlencoded form would
 *    send as one object (a password is left out; a file gives its name),
 *    the configured service headers, and a `data-header` the form promotes
 *    when the service is on the page's own origin;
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
 *   vb-email-form:error       { status, body, outcome, timedOut }   anything else: `status`
 *                             is 0 when no answer arrived, `body` the parsed JSON (or the
 *                             text), `outcome` the coordinator's name for what happened,
 *                             `timedOut` true when the form's time limit passed
 */

import { VBService } from '../lib/vb-service.js';
import { claim, claimPost, warnRetired, toService } from '../lib/service-form.js';

const SELECTOR = 'form[data-vb-email-form]';
const NAME = 'email-form';
const MARKER = 'data-vb-email-form';

/**
 * @param {HTMLFormElement} form
 * @param {string} type
 * @param {unknown} detail
 */
function emit(form, type, detail) {
  form.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
}

/**
 * Forms this utility has adapted. Known by element, not by the marker
 * attribute: a copy of an adapted form carries the attribute and none of
 * the listeners.
 * @type {WeakSet<HTMLFormElement>}
 */
const ADAPTED = new WeakSet();

/** @param {HTMLFormElement} form */
function enhance(form) {
  if (ADAPTED.has(form)) return;
  ADAPTED.add(form);
  form.setAttribute('data-vb-email-form-init', '');

  // What an earlier version read, each with what the coordinator reads now.
  warnRetired(form, NAME, 'data-vb-email-', {
    success: 'the text of [data-form-success] in the form, or data-message-success on the form',
    error: 'the text of [data-form-error] in the form, or data-message-network on the form',
    'loading-label': 'data-loading on the submit button',
  }, '[data-form-success] and [data-form-error] in the form');

  // The coordinator is the one sender. Fetch mode sends, and the service
  // answers with JSON: its errors are RFC 9457 problems, which the
  // coordinator puts at their fields.
  claimPost(form, 'the contact service', NAME, MARKER);
  claim(form, 'data-submit', 'fetch', 'the form coordinator sends its fields to the contact service.', NAME, MARKER);
  claim(form, 'data-response', 'json', 'the contact service answers with JSON.', NAME, MARKER);

  form.addEventListener('vb:request', (event) => {
    const detail = /** @type {CustomEvent} */ (event).detail;
    if (detail.form !== form) return;
    // The fields are the whole request. The server chooses the recipient
    // and the template; a field named `to` is just another field to it.
    const sending = toService(detail, VBService.resolve('contact'), NAME);
    detail.request = sending.request(sending.fields);
    emit(form, 'vb-email-form:submitting', {});
  });

  form.addEventListener('vb:response', (event) => {
    const { form: target, response, outcome, data, text, timedOut } = /** @type {CustomEvent} */ (event).detail;
    if (target !== form) return;
    if (outcome === 'success' || outcome === 'redirect') {
      emit(form, 'vb-email-form:success', { id: /** @type {any} */ (data)?.id });
      // Reset on success unless the form opted out. The coordinator shows
      // its success message afterwards, and a reset leaves that in place.
      if (outcome === 'success' && !form.hasAttribute('data-vb-email-no-reset')) form.reset();
      return;
    }
    emit(form, 'vb-email-form:error', { status: response?.status ?? 0, body: data ?? text, outcome, timedOut: timedOut === true });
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
