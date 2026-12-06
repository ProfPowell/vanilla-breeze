/**
 * Which forms the form coordinator gates.
 *
 * `data-validate` asks for the coordinator's validation; `data-submit`
 * asks for one of its submit modes and works on its own, with the
 * browser's validation. Either way the coordinator cancels the native
 * submit, fires `vb:beforesubmit` once the form is valid, and then submits
 * in the chosen mode. Code that acts on a form's submission (a loading
 * button, a wizard, a sender) uses this to know that the raw `submit`
 * event is not the whole story for that form.
 *
 * The email and newsletter forms (`data-vb-email-form`,
 * `data-vb-newsletter-form`) are the coordinator's too: their utilities
 * are adapters that give the coordinator a service address and leave the
 * sending and the showing to it. They are gated from the start, whichever
 * script loads first; until its utility has loaded, such a form is
 * submitted natively to its `action`, as it is without script.
 *
 * This module imports nothing, so a lazily loaded utility can use it
 * without pulling the coordinator into its chunk.
 */

/** Selector for forms the coordinator gates. */
export const COORDINATED = 'form[data-validate], form[data-submit], form[data-vb-email-form], form[data-vb-newsletter-form]';

/**
 * @param {Element|null|undefined} form
 * @returns {boolean}
 */
export function isCoordinated(form) {
  return !!form?.matches(COORDINATED);
}
