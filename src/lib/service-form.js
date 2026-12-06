/**
 * What the form utilities that post to a /go service share
 * (data-vb-email-form, data-vb-newsletter-form).
 *
 * Each of them is an adapter on the form coordinator: the coordinator
 * validates, sends and shows the result, and the adapter replaces the
 * request with one addressed to its service.
 */

import { VBService } from './vb-service.js';

/**
 * Set an attribute an adapter needs, and say so when that replaces what
 * the author wrote: the form then does something else than its markup
 * says.
 *
 * @param {HTMLFormElement} form
 * @param {string} attribute
 * @param {string} value
 * @param {string} why - The reason, as a sentence for the console
 * @param {string} utility - The utility's name, for the console
 * @param {string} marker - The attribute that names the form, for the console
 */
export function claim(form, attribute, value, why, utility, marker) {
  const authored = form.getAttribute(attribute);
  if (authored !== null && authored.trim().toLowerCase() !== value) {
    console.warn(`[${utility}] ${attribute}="${authored}" is replaced by "${value}" on a ${marker} form: ${why}`, form);
  }
  form.setAttribute(attribute, value);
}

/**
 * The form's fields as one flat object, for a service that reads JSON.
 * Text entries only: a file stays in the page. A password stays in the
 * page too, since nothing a contact or a newsletter service does needs
 * one. A name sent more than once (a checkbox group, a multiple select)
 * is a list.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} submitter
 * @returns {Record<string, string | string[]>}
 */
export function textFields(form, submitter) {
  /** @type {FormData} */
  let entries;
  try {
    entries = submitter ? new FormData(form, submitter) : new FormData(form);
  } catch {
    entries = new FormData(form); // the element given is not one of the form's submit buttons
  }
  const secret = new Set([...form.elements]
    .filter((el) => /** @type {HTMLInputElement} */ (el).type === 'password')
    .map((el) => /** @type {HTMLInputElement} */ (el).name));

  /** @type {Record<string, string | string[]>} */
  const data = Object.create(null);
  for (const [name, value] of entries) {
    if (typeof value !== 'string' || secret.has(name)) continue;
    if (name in data) data[name] = /** @type {string[]} */ ([]).concat(data[name], value);
    else data[name] = value;
  }
  return data;
}

/**
 * The request the coordinator is about to send, addressed to a service
 * instead: a JSON POST with the configured service headers, and the
 * `Accept` the form asked for.
 *
 * @param {Request} original - The request the coordinator built
 * @param {string} address - The service address, absolute or relative to the page
 * @param {unknown} body
 * @returns {Request}
 */
export function serviceRequest(original, address, body) {
  return new Request(new URL(address, location.href), {
    method: 'POST',
    headers: {
      ...VBService.headers(),
      accept: original.headers.get('accept') ?? 'application/json, application/problem+json',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}
