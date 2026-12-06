/**
 * What the form utilities that post to a /go service share
 * (data-vb-email-form, data-vb-newsletter-form).
 *
 * Each of them is an adapter on the form coordinator: the coordinator
 * validates, sends and shows the result, and the adapter replaces the
 * request with one addressed to its service.
 */

import { VBService } from './vb-service.js';
import { controlName, isSameOrigin, headerControls, takeEntry } from './form-request.js';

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
 * A form for a /go service is a POST. The coordinator plans the request
 * from the form's own method, so the method is made "post" here: a form
 * with none would be planned, and announced in the console, as a GET that
 * is never sent. With no method the form is also broken where script has
 * not run, which is worth a line of its own.
 *
 * @param {HTMLFormElement} form
 * @param {string} service - What takes the form, for the console ("the contact service")
 * @param {string} utility
 * @param {string} marker
 */
export function claimPost(form, service, utility, marker) {
  if (!form.hasAttribute('method')) {
    console.warn(`[${utility}] This ${marker} form has no method. With script it is posted to ${service} all the same; without script the browser would send it as a GET, which the service does not take. Write method="post".`, form);
  }
  claim(form, 'method', 'post', `${service} takes a POST.`, utility, marker);
}

/**
 * Name what an earlier version of a utility read and this one does not,
 * each with what replaces it. A text an author wrote (a translation,
 * often) would otherwise be dropped without a word.
 *
 * @param {HTMLFormElement} form
 * @param {string} utility
 * @param {string} prefix - What the names begin with, such as "data-vb-email-"
 * @param {Record<string, string>} gone - The rest of each attribute's name, and what to use now
 * @param {string} status - What replaces the status element, `[${prefix}status]`
 */
export function warnRetired(form, utility, prefix, gone, status) {
  for (const [rest, now] of Object.entries(gone)) {
    const attribute = `${prefix}${rest}`;
    if (form.hasAttribute(attribute)) console.warn(`[${utility}] ${attribute} is no longer read. Use ${now}.`, form);
  }
  const selector = `[${prefix}status]`;
  if (form.querySelector(selector)) console.warn(`[${utility}] ${selector} is no longer filled. Use ${status}.`, form);
}

/** Forms the console has been told about: a file, of which the name is sent. */
const FILE_SAID = new WeakSet();

/**
 * The controls whose `data-header` the coordinator made a header of the
 * request it built, when the service is on the page's own origin. Only
 * there does a promoted value travel as a header; to another origin it
 * stays in the body (F-H2), so nothing is promoted and nothing is taken
 * out.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} submitter
 * @param {Request} original - The request the coordinator built
 * @param {URL} address - Where the adapter sends
 * @returns {Element[]}
 */
function promotedControls(form, submitter, original, address) {
  if (!isSameOrigin(address.href, location.origin)) return [];
  // The same controls the coordinator promotes, and of those the ones
  // whose header its request does carry: it promotes none when the
  // form's own action is on another origin.
  return headerControls(form, submitter).filter((el) => {
    const header = el.getAttribute('data-header')?.trim() ?? '';
    return header !== '' && original.headers.has(header);
  });
}

/**
 * The form's fields as one flat object, for a service that reads JSON:
 * what a urlencoded form would send, under the same names. A file gives
 * its name, as it does there. A name sent more than once (a checkbox
 * group, a multiple select) is a list. A password stays in the page:
 * nothing a contact or a newsletter service does needs one.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} submitter
 * @param {Element[]} promoted - Controls whose entries go as headers, not in the body
 * @param {string} utility - For the console
 * @returns {Record<string, string | string[]>}
 */
function textFields(form, submitter, promoted, utility) {
  /** @type {FormData} */
  let entries;
  try {
    entries = submitter ? new FormData(form, submitter) : new FormData(form);
  } catch {
    entries = new FormData(form); // the element given is not one of the form's submit buttons
  }
  // A control promoted to a header leaves the body, as in any fetch-mode form (F-H1).
  for (const el of promoted) {
    if (controlName(el) !== '') takeEntry(entries, form, el, submitter);
  }
  const secret = new Set([...form.elements]
    .filter((el) => /** @type {HTMLInputElement} */ (el).type === 'password')
    .map((el) => /** @type {HTMLInputElement} */ (el).name));

  /** @type {Record<string, string | string[]>} */
  const data = Object.create(null);
  for (const [name, value] of entries) {
    if (secret.has(name)) continue;
    if (typeof value !== 'string' && value.name !== '' && !FILE_SAID.has(form)) {
      FILE_SAID.add(form);
      console.warn(`[${utility}] A file is chosen. The service reads text, so only the file's name is sent, whatever the form's enctype.`, form);
    }
    const text = typeof value === 'string' ? value : value.name;
    if (name in data) data[name] = /** @type {string[]} */ ([]).concat(data[name], text);
    else data[name] = text;
  }
  return data;
}

/**
 * A submission the coordinator is about to send, as an adapter needs it:
 * the form's fields, and the request that carries a body to the service.
 *
 * The request is a JSON POST with the configured service headers, the
 * `Accept` the form asked for, and the headers the coordinator promoted
 * from `data-header` controls when the service is on the page's own
 * origin.
 *
 * @param {{ form: HTMLFormElement, submitter: HTMLElement | null, request: Request }} detail - Of `vb:request`
 * @param {string} address - The service address, absolute or relative to the page
 * @param {string} utility - The utility's name, for the console
 * @returns {{ fields: Record<string, string | string[]>, request: (body: unknown) => Request }}
 */
export function toService(detail, address, utility) {
  const { form, submitter, request: original } = detail;
  const url = new URL(address, location.href);
  const promoted = promotedControls(form, submitter, original, url);

  /** @type {Record<string, string>} */
  const headers = {
    ...VBService.headers(),
    accept: original.headers.get('accept') ?? 'application/json, application/problem+json',
  };
  // The form's own header comes after the site's: it is the more particular of the two.
  for (const el of promoted) {
    const header = /** @type {string} */ (el.getAttribute('data-header')).trim();
    const value = original.headers.get(header);
    if (value !== null) headers[header] = value;
  }
  headers['content-type'] = 'application/json';

  return {
    fields: textFields(form, submitter, promoted, utility),
    request: (body) => new Request(url, { method: 'POST', headers, body: JSON.stringify(body) }),
  };
}
