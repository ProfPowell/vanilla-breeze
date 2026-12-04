/**
 * Form Coordinator — Vanilla Breeze
 *
 * Orchestrates form-level validation, submission, and error summary for
 * forms that opt in via `data-validate`. Works with the FormField web
 * component for field-level validation timing.
 *
 * `data-submit` also works on its own. Without `data-validate` the form
 * keeps the browser's validation and its messages (no `novalidate`), so a
 * submit event means the form is already valid; `vb:beforesubmit` and the
 * chosen mode then run as they do with `data-validate`.
 *
 * Submit modes (via `data-submit` attribute on <form>):
 *   - absent / "native": validate then submit natively (requestSubmit with
 *     the original submitter, so its name/value/formaction/formmethod apply)
 *   - "event": validate then dispatch cancelable `vb:submit` with FormData
 *   - "fetch": validate then send via fetch with loading/success/error states
 *     (honours the submitter's formaction, formmethod and formenctype; not
 *     formtarget: the response is handled in the page)
 *
 * A submitter with `formnovalidate` skips validation in every mode.
 *
 * Error summary supports two authored patterns:
 *   - <section data-form-summary role="alert" tabindex="-1" hidden>
 *       <h2 data-summary-heading>...</h2> <ul data-summary-list></ul>
 *     </section>
 *   - Legacy: <output class="error-summary" role="alert" tabindex="-1">
 *
 * Form-level text overrides (all optional, for i18n):
 *   data-label-summary[-one|-other|...]  "Please fix {count} errors:" (Intl.PluralRules)
 *   data-label-group                     fallback legend for fieldset entries
 *   data-message-min-checked             "Select at least {min}"
 *   data-message-max-checked             "Select no more than {max}"
 *   data-message-invalid-selection       fallback fieldset message
 *   data-message-match                   "Values do not match"
 *   data-message-network                 network error text
 *   data-message-success                 success text, when no [data-form-success] is authored
 */

import { COORDINATED } from './form-coordinated.js';

const VALIDITY_KEYS = [
  'valueMissing', 'typeMismatch', 'patternMismatch', 'tooShort', 'tooLong',
  'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput',
];

const DEFAULTS = {
  'data-label-group': 'Group',
  'data-message-min-checked': 'Select at least {min}',
  'data-message-max-checked': 'Select no more than {max}',
  'data-message-invalid-selection': 'Invalid selection',
  'data-message-match': 'Values do not match',
  'data-message-network': 'Something went wrong. Please try again.',
  'data-message-success': 'Sent. Thank you.',
};

/** Forms whose next submit event must pass through untouched (native mode). */
const BYPASS = new WeakSet();
/** Bare controls the coordinator marked aria-invalid. */
const MARKED = new WeakSet();
/**
 * For a form with a fetch-mode request pending: the function that ends its
 * sending state.
 * @type {WeakMap<HTMLFormElement, () => void>}
 */
const PENDING = new WeakMap();
/**
 * What the server said about a form's last attempt: for each message, the
 * function that takes it back. A server message describes one attempt. It
 * goes when the user edits the field, and all of them go when the form is
 * submitted again or reset, so the server judges the new attempt and a
 * stale message can never block it.
 * @type {WeakMap<HTMLFormElement, Set<() => void>>}
 */
const SERVER_ERRORS = new WeakMap();
/** How long a form waits for the browser to leave after a redirect. */
const NAVIGATION_GRACE_MS = 10000;
let uid = 0;

// ── Text helpers ─────────────────────────────────────────────────────

/**
 * Resolve an overridable string: element attribute, then form attribute,
 * then the built-in default. `{name}` placeholders are filled from vars.
 * @param {HTMLFormElement} form
 * @param {Element|null} el
 * @param {string} attr
 * @param {Record<string, string|number>} [vars]
 */
function text(form, el, attr, vars = {}) {
  const tpl = el?.getAttribute(attr) ?? form.getAttribute(attr) ?? DEFAULTS[attr] ?? '';
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

function summaryHeading(form, count) {
  const lang = form.closest('[lang]')?.getAttribute('lang') || undefined;
  let category = 'other';
  try { category = new Intl.PluralRules(lang).select(count); } catch { /* bad lang tag */ }
  const tpl = form.getAttribute(`data-label-summary-${category}`)
    ?? form.getAttribute('data-label-summary')
    ?? (count === 1 ? 'Please fix {count} error:' : 'Please fix {count} errors:');
  return tpl.replaceAll('{count}', String(count));
}

// ── Field helpers ────────────────────────────────────────────────────

/**
 * Validatable controls in tree order (form="" association included). A
 * custom element that says it validates but exposes no validity is left
 * out: reading its validity would stop the whole submission.
 */
function getControls(form) {
  return /** @type {HTMLInputElement[]} */ ([...form.elements])
    .filter(el => /** @type {any} */ (el).willValidate
      && /** @type {any} */ (el).validity
      && !('honeypot' in /** @type {HTMLElement} */ (el).dataset));
}

/** Text inputs that carry a data-match constraint. */
function getMatchFields(form) {
  return getControls(form).filter(f => f.dataset.match);
}

function getFormFields(form) {
  return /** @type {any[]} */ ([...form.querySelectorAll('form-field[data-upgraded]')]);
}

/** The upgraded form-field that owns this control, if any. */
function owningFormField(el) {
  const ff = /** @type {any} */ (el.closest('form-field[data-upgraded]'));
  return ff && ff.input === el ? ff : null;
}

function ensureId(el) {
  if (!el.id) el.id = `vb-field-${++uid}`;
  return el.id;
}

/** Smooth scrolling, unless the user has asked for less motion. */
function scrollBehavior() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

function isFocusable(el) {
  return !el.disabled && !el.closest('[inert], [hidden]') && el.getClientRects().length > 0;
}

function getLabelText(form, field) {
  if (field.type === 'radio') {
    const legend = field.closest('fieldset')?.querySelector(':scope > legend')?.textContent?.trim();
    if (legend) return legend;
  }
  const ff = owningFormField(field);
  if (ff?.fieldName) return ff.fieldName;
  return field.labels?.[0]?.textContent?.trim()
    || field.getAttribute('aria-label')
    || controlName(field)
    || field.id
    || text(form, null, 'data-label-group');
}

/**
 * The message the user sees for a control: form-field's resolved message,
 * then the rendered output.error, then data-message-*, then the browser's.
 */
function getMessage(field) {
  const ff = owningFormField(field);
  if (ff && typeof ff.errorMessage === 'string' && ff.errorMessage) return ff.errorMessage;
  const rendered = findErrorOutput(field)?.textContent?.trim();
  if (rendered) return rendered;
  for (const key of VALIDITY_KEYS) {
    if (!field.validity[key]) continue;
    const msg = field.getAttribute(`data-message-${key.toLowerCase()}`);
    if (msg) return msg;
    break;
  }
  return field.validationMessage;
}

function findErrorOutput(field) {
  const ids = field.getAttribute('aria-describedby')?.split(/\s+/) ?? [];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el?.tagName === 'OUTPUT' && el.classList.contains('error')) return el;
  }
  const formField = field.closest('form-field');
  return formField?.querySelector('output.error') ?? null;
}

/** First focusable control inside a container (fieldset group target). */
function firstControl(container) {
  return /** @type {HTMLElement|null} */ (
    container.querySelector('input:not([type="hidden"]), select, textarea, button')
  );
}

// ── Cross-field: data-match ──────────────────────────────────────────

function findMatchTarget(field, form) {
  const targetId = field.dataset.match;
  if (!targetId) return null;
  return form.querySelector(`#${CSS.escape(targetId)}`)
    ?? form.querySelector(`[name="${CSS.escape(targetId)}"]`);
}

function checkMatch(field, form) {
  const target = findMatchTarget(field, form);
  if (!target) return;

  field.setCustomValidity('');

  if (field.value && target.value && field.value !== target.value) {
    const msg = text(form, field, 'data-message-match');
    field.setCustomValidity(msg);
    const output = findErrorOutput(field);
    if (output) output.textContent = msg;
  } else if (field.validity.valid) {
    const output = findErrorOutput(field);
    if (output) output.textContent = '';
  }
}

// ── Checkbox group: data-min-checked / data-max-checked ──────────────

function checkFieldset(form, fieldset) {
  const boxes = [...fieldset.querySelectorAll('input[type="checkbox"]')];
  const count = boxes.filter(b => b.checked).length;
  const min = parseInt(fieldset.dataset.minChecked ?? '0', 10);
  const max = parseInt(fieldset.dataset.maxChecked ?? '999', 10);
  const output = fieldset.querySelector(':scope > output');

  let msg = null;
  if (count < min) msg = text(form, fieldset, 'data-message-min-checked', { min, max });
  if (count > max) msg = text(form, fieldset, 'data-message-max-checked', { min, max });

  if (output) output.textContent = msg ?? '';

  if (msg) {
    fieldset.dataset.invalid = '';
  } else {
    delete fieldset.dataset.invalid;
  }

  return !msg;
}

function groupFieldsets(form) {
  return [...form.querySelectorAll('fieldset[data-min-checked], fieldset[data-max-checked]')];
}

// ── Error collection ─────────────────────────────────────────────────

/**
 * Every current error as { target, text }, in document order. Radio groups
 * yield one entry linking the group's first radio; fieldset groups link
 * their first control.
 */
function collectErrors(form) {
  /** @type {{ target: HTMLElement, label: string, message: string }[]} */
  const errors = [];
  const seenRadio = new Set();

  for (const field of getControls(form)) {
    if (field.validity.valid) continue;
    let target = field;
    if (field.type === 'radio' && field.name) {
      if (seenRadio.has(field.name)) continue;
      seenRadio.add(field.name);
      target = /** @type {HTMLInputElement} */ (
        getControls(form).find(c => c.type === 'radio' && c.name === field.name) ?? field
      );
    }
    errors.push({ target, label: getLabelText(form, field), message: getMessage(field) });
  }

  for (const fs of form.querySelectorAll('fieldset[data-invalid]')) {
    const target = firstControl(fs);
    if (!target) continue;
    const output = fs.querySelector(':scope > output');
    errors.push({
      target,
      label: fs.querySelector(':scope > legend')?.textContent?.trim() || text(form, fs, 'data-label-group'),
      message: output?.textContent?.trim() || text(form, fs, 'data-message-invalid-selection'),
    });
  }

  errors.sort((a, b) =>
    a.target.compareDocumentPosition(b.target) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  return errors;
}

function firstInvalidControl(form) {
  return collectErrors(form).map(e => e.target).find(isFocusable) ?? null;
}

// ── Error summary ────────────────────────────────────────────────────

function findSummary(form) {
  const authored = form.querySelector('[data-form-summary]');
  if (authored) return { el: /** @type {HTMLElement} */ (authored), type: 'authored', signature: '', active: false };

  const legacy = form.querySelector('output.error-summary');
  if (legacy) return { el: /** @type {HTMLElement} */ (legacy), type: 'legacy', signature: '', active: false };

  return null;
}

function buildLinks(errors) {
  return errors.map(e => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#${ensureId(e.target)}`;
    a.textContent = `${e.label}: ${e.message}`;
    li.append(a);
    return li;
  });
}

/**
 * Render the summary. Skips the DOM write when the error set is unchanged
 * so the live region is not re-announced.
 */
function updateSummary(form, summary, { focus = false } = {}) {
  if (!summary) return;

  const errors = collectErrors(form);

  if (errors.length === 0) {
    clearSummary(summary);
    return;
  }

  summary.active = true;
  const signature = errors.map(e => `${ensureId(e.target)}\u0000${e.label}\u0000${e.message}`).join('\u0001');
  const changed = signature !== summary.signature;
  summary.signature = signature;

  if (summary.type === 'authored') {
    if (changed) {
      summary.el.querySelector('[data-summary-list]')?.replaceChildren(...buildLinks(errors));
      const heading = summary.el.querySelector('[data-summary-heading]');
      if (heading) heading.textContent = summaryHeading(form, errors.length);
    }
    if (summary.el.hidden || !summary.el.hasAttribute('data-state-visible')) {
      summary.el.hidden = false;
      void summary.el.offsetHeight; // start the expand transition from the collapsed state
      summary.el.dataset.stateVisible = '';
    }
  } else if (changed) {
    const p = document.createElement('p');
    p.textContent = summaryHeading(form, errors.length);
    const ul = document.createElement('ul');
    ul.append(...buildLinks(errors));
    summary.el.replaceChildren(p, ul);
  }

  if (focus) summary.el.focus();
}

function transitionMs(el) {
  const cs = getComputedStyle(el);
  const list = (v) => v.split(',').map(s => parseFloat(s) * (s.trim().endsWith('ms') ? 1 : 1000) || 0);
  const d = list(cs.transitionDuration);
  const delay = list(cs.transitionDelay);
  return Math.max(0, ...d.map((v, i) => v + (delay[i] ?? delay[0] ?? 0)));
}

function clearSummary(summary) {
  if (!summary) return;
  summary.active = false;
  summary.signature = '';
  if (summary.type === 'authored') {
    const el = summary.el;
    delete el.dataset.stateVisible;
    const done = () => {
      if (el.hasAttribute('data-state-visible')) return; // re-shown meanwhile
      el.hidden = true;
      el.querySelector('[data-summary-list]')?.replaceChildren();
    };
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ms = reduce ? 0 : transitionMs(el);
    if (ms === 0) done();
    else setTimeout(done, ms + 50);
  } else {
    summary.el.replaceChildren();
  }
}

function bindSummaryLinks(summary) {
  if (!summary) return;
  summary.el.addEventListener('click', (e) => {
    const link = /** @type {Element} */ (e.target).closest('a[href^="#"]');
    if (!link) return;
    e.preventDefault();
    const target = document.getElementById((link.getAttribute('href') ?? '#').slice(1));
    if (target) {
      target.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      target.focus();
    }
  });
}

// ── Bare controls (no form-field): aria-invalid on submit ────────────

function markBareControls(form) {
  for (const field of getControls(form)) {
    if (owningFormField(field)) continue;
    if (!field.validity.valid) {
      field.setAttribute('aria-invalid', 'true');
      MARKED.add(field);
    } else if (MARKED.has(field)) {
      field.removeAttribute('aria-invalid');
      MARKED.delete(field);
    }
  }
}

function unmarkIfValid(e) {
  const field = /** @type {HTMLInputElement} */ (e.target);
  if (!MARKED.has(field)) return;
  const group = field.type === 'radio' && field.form && field.name
    ? getControls(field.form).filter(c => c.type === 'radio' && c.name === field.name)
    : [field];
  for (const f of group) {
    if (MARKED.has(f) && f.validity.valid) {
      f.removeAttribute('aria-invalid');
      MARKED.delete(f);
    }
  }
}

// ── Form-level status elements ───────────────────────────────────────

function getErrorElement(form) {
  let el = /** @type {HTMLElement|null} */ (form.querySelector('[data-form-error]'));
  if (!el) {
    el = document.createElement('p');
    el.setAttribute('data-form-error', '');
    el.hidden = true;
    form.prepend(el);
  }
  if (!el.hasAttribute('role')) el.setAttribute('role', 'alert');
  return el;
}

/**
 * What an author wrote inside a form's [data-form-error], kept so that a
 * server's message can borrow the region and the authored content can come
 * back for a later, generic failure. null means the author wrote nothing.
 * @type {WeakMap<HTMLElement, ChildNode[] | null>}
 */
const AUTHORED_ERROR = new WeakMap();

/**
 * One line of the form-level region. A line is an element, so a control
 * can point at its own line with aria-describedby, and the line can go
 * when the control is corrected.
 * @param {string} message
 */
function errorLine(message) {
  const line = document.createElement('span');
  line.setAttribute('data-form-error-line', '');
  line.id = `vb-form-error-${++uid}`;
  line.textContent = message;
  return line;
}

/**
 * Show the form-level error region.
 *
 * @param {HTMLFormElement} form
 * @param {object} [options]
 * @param {HTMLElement[]} [options.lines] - Messages from the server, one
 *   element per line. With none, the region shows what the author wrote in
 *   it, else the data-message-network text.
 * @param {boolean} [options.focus] - Move focus to the region, because it
 *   carries the messages. Focus and view then point at one place.
 * @param {boolean} [options.scroll] - When focus is not moved here, bring
 *   the region into view. Off when something beside it already has focus.
 */
function showFormError(form, { lines = [], focus = false, scroll = true } = {}) {
  const el = getErrorElement(form);
  if (!AUTHORED_ERROR.has(el)) {
    const authored = !el.hasAttribute('data-vb-generated') && el.textContent.trim() !== '';
    AUTHORED_ERROR.set(el, authored ? [...el.childNodes] : null);
  }
  const authored = AUTHORED_ERROR.get(el);

  if (lines.length) {
    el.replaceChildren(...lines);
  } else if (authored) {
    el.replaceChildren(...authored);
  } else {
    el.textContent = text(form, null, 'data-message-network');
    el.setAttribute('data-vb-generated', '');
  }
  el.hidden = false;
  if (focus) {
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
    el.focus();
  } else if (scroll) {
    el.scrollIntoView({ block: 'nearest' });
  }
}

function showNetworkError(form) {
  form.dataset.error = 'network';
  showFormError(form);
}

/** Clear data-error and hide the form-level error region. */
function clearErrorStatus(form) {
  delete form.dataset.error;
  const errorEl = /** @type {HTMLElement|null} */ (form.querySelector('[data-form-error]'));
  if (errorEl) errorEl.hidden = true;
}

function resetStatus(form) {
  delete form.dataset.success;
  const successEl = /** @type {HTMLElement|null} */ (form.querySelector('[data-form-success]'));
  if (successEl) {
    successEl.hidden = true;
    // An emptied status region announces its text again on the next success.
    if (successEl.hasAttribute('data-vb-generated')) successEl.textContent = '';
  }
  clearErrorStatus(form);
}

/**
 * Say that the submission worked.
 *
 * An authored [data-form-success] is shown and focused; when it is a child
 * of the form, the stylesheet lets it replace the form's content. With
 * none authored, a status message is added at the end of the form and the
 * form stays as it was: there is nothing to replace it with, and hiding
 * every child used to leave an empty box and no announcement.
 *
 * @param {HTMLFormElement} form
 */
function showSuccess(form) {
  form.dataset.success = '';
  let successEl = /** @type {HTMLElement|null} */ (form.querySelector('[data-form-success]'));

  if (!successEl || successEl.hasAttribute('data-vb-generated')) {
    if (!successEl) {
      successEl = document.createElement('p');
      successEl.setAttribute('data-form-success', '');
      successEl.setAttribute('data-vb-generated', '');
      successEl.setAttribute('role', 'status');
      successEl.hidden = true;
      form.append(successEl);
    }
    const region = successEl;
    region.hidden = false;
    // A status region announces a change to its content, so it is shown
    // empty first and filled a frame later. Focus stays where it is.
    requestAnimationFrame(() => {
      if (form.hasAttribute('data-success')) region.textContent = text(form, null, 'data-message-success');
    });
    return;
  }

  successEl.hidden = false;
  if (!successEl.hasAttribute('tabindex')) successEl.tabIndex = -1;
  if (!successEl.hasAttribute('role')) successEl.setAttribute('role', 'status');
  successEl.focus();
}

// ── Submission ───────────────────────────────────────────────────────

/** The spec's default button: first submit button in tree order. */
function defaultButton(form) {
  return /** @type {HTMLElement|null} */ ([...form.elements].find(el =>
    (el instanceof HTMLButtonElement && el.type === 'submit')
    || (el instanceof HTMLInputElement && (el.type === 'submit' || el.type === 'image'))) ?? null);
}

function formData(form, submitter) {
  try {
    return submitter ? new FormData(form, submitter) : new FormData(form);
  } catch {
    return new FormData(form);
  }
}

/** The encodings HTML defines, and the only ones fetch mode sends. */
const ENCODINGS = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];

/**
 * What fetch mode will send, or the authored value it cannot send.
 *
 * The method is the submitter's formmethod, else the form's method, else
 * POST. For a POST the encoding is the submitter's formenctype, else the
 * form's enctype, else multipart (fetch mode's default, so file inputs
 * keep working), not the native urlencoded.
 *
 * Both are read from the attributes as authored. The IDL properties map a
 * value they do not know to a default, which is how method="put" used to
 * go out as POST and enctype="application/json" as urlencoded, silently.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement|null} submitter
 * @returns {{ method: 'GET'|'POST', type: string } | { unsupported: string, on: HTMLElement }}
 */
function requestPlan(form, submitter) {
  /**
   * @param {Element|null} el
   * @param {string} attr
   */
  const authored = (el, attr) => el?.getAttribute(attr)?.trim().toLowerCase() || '';

  const buttonMethod = authored(submitter, 'formmethod');
  const method = buttonMethod || authored(form, 'method') || 'post';
  if (method !== 'get' && method !== 'post') {
    return { unsupported: `method="${method}"`, on: buttonMethod && submitter ? submitter : form };
  }
  // A GET has no body, so its encoding is not looked at, as in the browser.
  if (method === 'get') return { method: 'GET', type: '' };

  const buttonType = authored(submitter, 'formenctype');
  const type = buttonType || authored(form, 'enctype') || 'multipart/form-data';
  if (!ENCODINGS.includes(type)) {
    return { unsupported: `enctype="${type}"`, on: buttonType && submitter ? submitter : form };
  }
  return { method: 'POST', type };
}

/**
 * Fetch body for an encoding. urlencoded and text/plain send a file's name,
 * as native submission does; fetch sets the matching Content-Type.
 * @param {FormData} data
 * @param {string} type
 * @returns {FormData|URLSearchParams|string}
 */
function encodeBody(data, type) {
  if (type === 'multipart/form-data') return data;
  const pairs = [...data].map(([k, v]) => [k, typeof v === 'string' ? v : v.name]);
  if (type === 'text/plain') {
    return pairs.map(([k, v]) => `${k}=${v}\r\n`).join('');
  }
  return new URLSearchParams(pairs);
}

/** @param {Response} response */
function isHtml(response) {
  return /^\s*(text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get('content-type') ?? '');
}

/**
 * Is this the address of the page the user is on? The fragment is ignored.
 * @param {string} url
 */
function isThisPage(url) {
  try {
    const there = new URL(url, document.baseURI);
    return there.origin === location.origin && there.pathname === location.pathname && there.search === location.search;
  } catch {
    return false;
  }
}

/**
 * @param {HTMLFormElement} form
 * @param {HTMLElement|null} submitter
 * @param {{ method: 'GET'|'POST', type: string }} plan - From requestPlan()
 */
async function fetchSubmit(form, submitter, plan) {
  const { method, type } = plan;

  const button = submitter ?? defaultButton(form);
  // The action is read as an attribute: form.action is the control named
  // "action" when the form has one. With no action the form goes to the
  // page's own address, as the platform has it, whatever <base> says.
  const authoredAction = form.getAttribute('action');
  let action = document.URL;
  if (submitter?.hasAttribute('formaction')) {
    action = /** @type {HTMLButtonElement} */ (submitter).formAction;
  } else if (authoredAction) {
    action = new URL(authoredAction, document.baseURI).href;
  }

  form.dataset.submitting = '';
  if (button) button.setAttribute('aria-disabled', 'true');

  const finish = () => {
    PENDING.delete(form);
    delete form.dataset.submitting;
    if (button && button.getAttribute('aria-busy') !== 'true') button.removeAttribute('aria-disabled');
  };
  PENDING.set(form, finish);

  try {
    const data = formData(form, submitter);
    let response;
    if (method === 'GET') {
      const url = new URL(action, document.baseURI);
      url.search = '';
      for (const [k, v] of data) {
        if (typeof v === 'string') url.searchParams.append(k, v);
      }
      response = await fetch(url, { method });
    } else {
      response = await fetch(action, { method, body: encodeBody(data, type) });
    }

    // The server answered with a redirect, fetch has already followed it,
    // and it led to a page. Take the user to that page, as a native form
    // would; showing the success message here would leave them on a page
    // the server moved them away from. The form keeps its sending state
    // until the page is left, so nothing can be sent twice on the way.
    //
    // Only a redirect that led somewhere that worked counts. A redirect to
    // an error, or to an answer that is not a page, is handled below like
    // any other response: the redirect itself says nothing about success.
    if (response.redirected && response.ok && isHtml(response)) {
      // A redirect back to this very page is how some servers answer an
      // invalid post, with their own one-time messages. It is not taken as
      // acceptance: the page loads again, but the form is not marked
      // data-success, so a saved draft survives the reload.
      if (!isThisPage(response.url)) form.dataset.success = '';
      location.assign(response.url);
      // If the browser never leaves (the user stays on a "leave this
      // page?" prompt, or stops the load), give the form back.
      setTimeout(() => {
        if (PENDING.get(form) !== finish) return;
        finish();
        if (form.hasAttribute('data-success')) showSuccess(form);
      }, NAVIGATION_GRACE_MS);
      return;
    }

    finish();

    if (!response.ok) {
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const body = await response.json();
        if (mapServerErrors(form, body?.errors)) return;
      }
      throw new Error(`Server error: ${response.status}`);
    }

    showSuccess(form);
  } catch {
    finish();
    showNetworkError(form);
  }
}

/**
 * @param {HTMLFormElement} form
 * @param {() => void} undo
 */
function rememberServerError(form, undo) {
  if (!SERVER_ERRORS.has(form)) SERVER_ERRORS.set(form, new Set());
  SERVER_ERRORS.get(form)?.add(undo);
}

/**
 * Take back everything the server said about the last attempt.
 * @param {HTMLFormElement} form
 */
function clearServerErrors(form) {
  const undos = SERVER_ERRORS.get(form);
  if (!undos) return;
  SERVER_ERRORS.delete(form);
  for (const undo of undos) undo();
}

/**
 * @param {Element} control
 * @param {string} id
 * @param {boolean} on
 */
function setDescribedBy(control, id, on) {
  const ids = (control.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean).filter(x => x !== id);
  if (on) ids.push(id);
  if (ids.length) control.setAttribute('aria-describedby', ids.join(' '));
  else control.removeAttribute('aria-describedby');
}

/**
 * Mark a control outside <form-field> with a server's message: custom
 * validity (so the summary lists it), aria-invalid, and a pointer to its
 * line in the form-level region when it has one. Editing any control of
 * that name takes the message back, and so does the next submit or a reset.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLInputElement} control - The control that carries the message
 * @param {Element[]} group - Every control of that name (a radio group has several)
 * @param {string} message
 * @param {HTMLElement|null} line - The control's line in the form-level region
 */
function markServerError(form, control, group, message, line) {
  control.setCustomValidity(message);
  control.setAttribute('aria-invalid', 'true');
  MARKED.add(control);
  if (line) setDescribedBy(control, line.id, true);

  const undo = () => {
    for (const el of group) {
      el.removeEventListener('input', undo);
      el.removeEventListener('change', undo);
    }
    SERVER_ERRORS.get(form)?.delete(undo);
    control.setCustomValidity('');
    if (control.validity.valid) {
      control.removeAttribute('aria-invalid');
      MARKED.delete(control);
    }
    if (line) {
      setDescribedBy(control, line.id, false);
      const region = line.parentElement;
      line.remove();
      // The last message has gone: so does the region.
      if (region && !region.querySelector('[data-form-error-line]')) region.hidden = true;
    }
  };
  for (const el of group) {
    el.addEventListener('input', undo);
    el.addEventListener('change', undo);
  }
  rememberServerError(form, undo);
}

/**
 * A message as the server sent it for one name: text, a number, or a list
 * of those. Anything else (an object, null) is not a message.
 * @param {unknown} value
 */
function messageText(value) {
  return (Array.isArray(value) ? value : [value])
    .filter(part => typeof part === 'string' || typeof part === 'number')
    .map(part => String(part).trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * A control's name. Some form-associated custom elements have the
 * attribute and no property.
 * @param {any} el
 */
function controlName(el) {
  return (typeof el.name === 'string' && el.name) || el.getAttribute?.('name') || '';
}

/** @param {any} el */
function isButton(el) {
  return el instanceof HTMLButtonElement
    || (el instanceof HTMLInputElement && ['submit', 'image', 'reset', 'button'].includes(el.type));
}

/**
 * Put a server's field errors where the user will see them. Each message
 * goes to the first place that fits:
 *
 *  1. the <form-field> that owns a control of that name;
 *  2. a control of that name that can carry a message: it is marked
 *     invalid, and its message is listed in the summary, or in the
 *     form-level region (with its label) when the form has no summary;
 *  3. the form-level region: with its label for a control that cannot
 *     carry a message (a custom element without setCustomValidity, a
 *     disabled control), and alone for a hidden control or a name no
 *     control has, such as `_form`. A button is never marked: nothing
 *     the user does to a button would take the message back.
 *
 * Nothing is dropped. Messages are always set as text, never as HTML.
 *
 * @param {HTMLFormElement} form
 * @param {unknown} errors - `{ name: message }`
 * @returns {boolean} false when there was no message to show
 */
function mapServerErrors(form, errors) {
  if (!errors || typeof errors !== 'object' || Array.isArray(errors)) return false;

  const summary = /** @type {any} */ (form)._vbSummary;
  /** @type {HTMLElement[]} */
  const lines = [];
  let any = false;

  for (const [name, value] of Object.entries(errors)) {
    const message = messageText(value);
    if (!message) continue;
    any = true;

    const controls = /** @type {any[]} */ ([...form.elements])
      .filter(el => controlName(el) === name && !isButton(el));

    const formField = controls.map(el => owningFormField(el)).find(Boolean);
    if (formField) {
      formField.setError(message);
      // Clear custom validity on next input so resubmission works
      formField.input?.addEventListener('input', () => formField.clearError(), { once: true });
      rememberServerError(form, () => formField.clearError());
      continue;
    }

    const control = controls.find(el => el.willValidate && typeof el.setCustomValidity === 'function');
    if (control) {
      const line = summary ? null : errorLine(`${getLabelText(form, control)}: ${message}`);
      markServerError(form, control, controls, message, line);
      if (line) lines.push(line);
      continue;
    }

    const shown = controls.find(el => el.type !== 'hidden');
    lines.push(errorLine(shown ? `${getLabelText(form, shown)}: ${message}` : message));
  }

  if (!any) return false;

  form.dataset.error = '';
  const inSummary = summary && collectErrors(form).length > 0;
  if (inSummary) updateSummary(form, summary, { focus: true });

  if (lines.length) {
    // The region takes focus when it carries the messages, so that focus
    // and view point at one place. Beside a focused summary it is shown.
    showFormError(form, { lines, focus: !inSummary, scroll: false });
  } else if (!inSummary) {
    firstInvalidControl(form)?.focus();
  }
  return true;
}

function submitNatively(form, submitter) {
  // The submission algorithm is not re-entrant while submit events are
  // firing, so requestSubmit() has to wait for the current dispatch to end.
  setTimeout(() => {
    if (!form.isConnected) return;
    const button = submitter?.isConnected && /** @type {any} */ (submitter).form === form ? submitter : null;
    BYPASS.add(form);
    try {
      if (button) form.requestSubmit(button);
      else form.requestSubmit();
    } catch {
      BYPASS.delete(form);
      form.submit();
    }
    BYPASS.delete(form);
  });
}

// ── Form enhancement ─────────────────────────────────────────────────

function enhanceForm(form) {
  if (form.hasAttribute('data-vb-enhanced')) return;

  // With data-validate the coordinator validates, so the browser must not.
  // With data-submit alone the browser's validation and messages stay.
  if (form.hasAttribute('data-validate')) form.setAttribute('novalidate', '');
  form.setAttribute('data-vb-enhanced', '');

  const summary = findSummary(form);
  /** @type {any} */ (form)._vbSummary = summary;
  if (summary) bindSummaryLinks(summary);

  for (const field of getMatchFields(form)) {
    field.addEventListener('input', () => checkMatch(field, form));
    field.addEventListener('blur', () => checkMatch(field, form));
    findMatchTarget(field, form)?.addEventListener('input', () => checkMatch(field, form));
  }

  for (const fs of groupFieldsets(form)) {
    fs.addEventListener('change', () => checkFieldset(form, fs));
  }

  form.addEventListener('input', unmarkIfValid);
  form.addEventListener('change', unmarkIfValid);

  form.addEventListener('submit', (e) => {
    // Second pass from our own requestSubmit(): let the browser submit.
    if (BYPASS.has(form)) {
      BYPASS.delete(form);
      return;
    }
    e.preventDefault();

    // In-flight guard: one request per submission. While a fetch-mode
    // request is pending, a second submit is dropped whichever way it
    // arrives (Enter, another button, script). aria-disabled on the button
    // stops none of those.
    if (form.hasAttribute('data-submitting')) return;

    const submitter = /** @type {HTMLElement|null} */ (/** @type {SubmitEvent} */ (e).submitter ?? null);
    resetStatus(form);
    // What the server said was about the last attempt. This is a new one.
    clearServerErrors(form);

    // formnovalidate on the submitter skips validation, as it does natively
    // (the form itself carries novalidate, so the browser can't do it).
    const skip = !!submitter?.hasAttribute('formnovalidate');

    if (!skip) {
      for (const ff of getFormFields(form)) ff.validate();
      for (const field of getMatchFields(form)) checkMatch(field, form);
      for (const fs of groupFieldsets(form)) checkFieldset(form, fs);
      markBareControls(form);
    }

    const valid = skip || (form.checkValidity() && !form.querySelector('fieldset[data-invalid]'));

    if (!valid) {
      if (summary) {
        updateSummary(form, summary, { focus: true });
      } else if (!form.hasAttribute('data-validate') && !form.reportValidity()) {
        // data-submit alone: the browser reports its own way. It let the
        // submit through, so this is a check only the coordinator makes
        // (data-match on values filled without input events, for one).
        // The browser has now shown the message on the first invalid control.
      } else {
        const first = firstInvalidControl(form);
        if (first) {
          first.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
          first.focus();
        }
      }
      return;
    }

    clearSummary(summary);

    const submitMode = form.dataset.submit ?? 'native';

    // A method or encoding fetch mode cannot send is an authoring error,
    // and says so. Sending something else in its place would hide the
    // mistake. This is settled before vb:beforesubmit, so nothing (a
    // loading button, bot protection) starts for a submission that will
    // not happen.
    let plan = null;
    if (submitMode === 'fetch') {
      plan = requestPlan(form, submitter);
      if ('unsupported' in plan) {
        console.error(`[form-coordinator] data-submit="fetch" cannot send ${plan.unsupported}. Nothing was sent.`, plan.on);
        showNetworkError(form);
        return;
      }
    }

    // Bot protection / loading-state hook — fires before submission
    const beforeEvent = new CustomEvent('vb:beforesubmit', {
      bubbles: true,
      cancelable: true,
      detail: { form, submitter },
    });
    form.dispatchEvent(beforeEvent);
    if (beforeEvent.defaultPrevented) return;

    if (plan && !('unsupported' in plan)) {
      fetchSubmit(form, submitter, plan);
    } else if (submitMode === 'event') {
      form.dispatchEvent(new CustomEvent('vb:submit', {
        bubbles: true,
        cancelable: true,
        detail: formData(form, submitter),
      }));
    } else {
      submitNatively(form, submitter);
    }
  });

  // A reset takes back what the server said about the values that have
  // just gone, and the error region with it. A success message stays: a
  // page may reset the form after a success, to take another entry. The
  // event fires before the values change and can still be cancelled, so
  // act after the dispatch.
  form.addEventListener('reset', (e) => {
    setTimeout(() => {
      if (e.defaultPrevented) return;
      clearServerErrors(form);
      clearErrorStatus(form);
    });
  });

  // Once the summary has been shown, keep it current on blur/change only —
  // never per keystroke — and only rewrite it when the error set changes.
  if (summary) {
    const refresh = () => requestAnimationFrame(() => {
      if (summary.active) updateSummary(form, summary);
    });
    form.addEventListener('focusout', refresh);
    form.addEventListener('change', refresh);
  }
}

// ── Init ─────────────────────────────────────────────────────────────

/**
 * Initialize form coordination globally.
 * Enhances all forms with `data-validate` or `data-submit` and observes
 * for dynamic additions.
 */
export function initFormCoordinator() {
  for (const form of document.querySelectorAll(COORDINATED)) {
    enhanceForm(/** @type {HTMLFormElement} */ (form));
  }

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const el = /** @type {Element} */ (node);
        if (el.matches?.(COORDINATED)) {
          enhanceForm(/** @type {HTMLFormElement} */ (el));
        }
        el.querySelectorAll?.(COORDINATED).forEach(f =>
          enhanceForm(/** @type {HTMLFormElement} */ (f))
        );
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // A page restored from the back/forward cache comes back exactly as it
  // was left. For a form that was followed by a redirect, that is still in
  // its sending state: make it usable again.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    for (const form of document.querySelectorAll('form[data-submitting]')) {
      PENDING.get(/** @type {HTMLFormElement} */ (form))?.();
      delete /** @type {HTMLFormElement} */ (form).dataset.success;
    }
  });
}
