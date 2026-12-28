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
 *   - "fetch": validate then send via fetch with loading/success/error states.
 *     The request is the one the markup asks for, by the form submission
 *     contract (admin/specs/form-submission-v1.md): method (with _method),
 *     address, encoding (JSON included), data-header and data-response. It
 *     honours the submitter's formaction, formmethod and formenctype; not
 *     formtarget: the response is handled in the page. Before it is sent,
 *     `vb:request` fires on the form with { form, submitter, request }: a
 *     listener may change the Request, replace it, or cancel the event to
 *     send nothing.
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
 *   data-message-value-type              "Enter a valid value." (a value that does not fit its data-value-type)
 *   data-message-network                 network error text
 *   data-message-success                 success text, when no [data-form-success] is authored
 */

import { COORDINATED } from './form-coordinated.js';
import {
  checkForm, planRequest, toRequest, valueFits, listedElements, controlName, submitMethod,
  classify, isHtmlType, isXhtmlType, isJsonType, isSameOrigin, decodeBody, readErrors, keyPath, retryDelay,
} from './form-request.js';
import { announce } from './announce.js';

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
  'data-message-timeout': 'No answer arrived. What you entered is still here. Try again.',
  'data-message-too-large': 'This is too large to send. Remove or shrink an attachment, then try again.',
  'data-message-denied': 'This was refused. You may need to sign in again.',
  'data-message-busy': 'The server is busy. Wait a moment, then try again.',
  'data-message-retry': 'You can try again now.',
  'data-message-rejected': 'This was not accepted. Check what you entered and try again.',
  'data-message-sending': 'Sending…',
  'data-message-success': 'Sent. Thank you.',
  'data-message-value-type': 'Enter a valid value.',
};

/**
 * The attribute that holds the form-level text for each outcome that is not an acceptance.
 * @type {Record<'failure' | 'denied' | 'busy' | 'invalid', keyof typeof DEFAULTS>}
 */
const OUTCOME_MESSAGE = {
  failure: 'data-message-network',
  denied: 'data-message-denied',
  busy: 'data-message-busy',
  invalid: 'data-message-rejected',
};

/** Forms the coordinator has enhanced. */
const ENHANCED = new WeakSet();
/** Forms whose next submit event must pass through untouched (native mode). */
const BYPASS = new WeakSet();
/** Forms with a deferred native submission scheduled via setTimeout. */
const NATIVE_PENDING = new WeakSet();
/** Forms transitioning between release() and renderOutcome() in fetch mode. */
const SETTLING = new WeakSet();
/** Fetch-mode forms the console has been told about: no method, so a GET. */
const NO_METHOD_SAID = new WeakSet();
/** Bare controls the coordinator marked aria-invalid. */
const MARKED = new WeakSet();
/**
 * Controls whose custom validity is the data-match check's own message,
 * and that message.
 * @type {WeakMap<Element, string>}
 */
const MATCH_ERRORS = new WeakMap();
/**
 * Controls whose custom validity is the type check's own message, and
 * that message. Another check's message (data-match, a server's) is never
 * cleared by this one.
 * @type {WeakMap<Element, string>}
 */
const TYPE_ERRORS = new WeakMap();
/**
 * For a form's last submit: the custom elements whose value does not fit
 * its type. They have no validity the coordinator can set, so the message
 * is on their <form-field> and they are listed here for the summary.
 * @type {WeakMap<HTMLFormElement, { control: HTMLElement, field: HTMLElement, message: string }[]>}
 */
const TYPE_BLOCKED = new WeakMap();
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
/**
 * For a form whose server asked for a pause (429, or 503 with Retry-After):
 * the time before which it is not sent again, and the function that ends
 * the wait.
 * @type {WeakMap<HTMLFormElement, { until: number, end: (over?: boolean) => void }>}
 */
const WAITING = new WeakMap();
/** How long a form waits for the browser to leave after a redirect. */
const NAVIGATION_GRACE_MS = 10000;
/** How long a request without files may take (F-L1). `data-timeout` changes it. */
const TIMEOUT_MS = 30000;
/** The longest a server can make a form wait before it is sent again (F-O7). */
const BUSY_MAX_MS = 60000;
/** A request still pending after this long is announced as in progress (F-S1). */
const SENDING_NOTICE_MS = 1000;
/** The longest delay a timer can count. A longer one would fire at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;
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
  return /** @type {HTMLInputElement[]} */ (listedElements(form))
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
  // A radio, and a checkbox that shares its name with another, stand for
  // their group: the fieldset's legend names it, not one option's label.
  const grouped = field.type === 'radio'
    || (field.type === 'checkbox' && listedElements(form).filter(el => /** @type {any} */ (el).type === 'checkbox' && controlName(el) === controlName(field)).length > 1);
  if (grouped) {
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

  // Another check's message on the same control (a type's, a server's) is
  // not this one's to replace or to clear.
  const ours = MATCH_ERRORS.get(field);
  const free = !field.validity.customError || field.validationMessage === ours;
  const differs = Boolean(field.value && target.value && field.value !== target.value);

  if (differs && free) {
    const msg = text(form, field, 'data-message-match');
    field.setCustomValidity(msg);
    MATCH_ERRORS.set(field, msg);
    const output = findErrorOutput(field);
    if (output) output.textContent = msg;
    return;
  }
  if (!differs && ours !== undefined) {
    if (free) field.setCustomValidity('');
    MATCH_ERRORS.delete(field);
  }
  if (field.validity.valid) {
    const output = findErrorOutput(field);
    if (output) output.textContent = '';
  }
}

// ── Typed values: data-value-type ────────────────────────────────────

/**
 * Hold a control to its data-value-type (F-J9 of the form submission
 * contract), whatever the form's encoding: a value that cannot be read as
 * that type makes the control invalid, with `data-message-value-type` (on
 * the control, else the form) as its message, and a value that can takes
 * the message back.
 *
 * A custom element has no custom validity the coordinator can set. Inside
 * a <form-field> the field carries the message (on submit only), and the
 * element is returned so the caller can stop the submission. Outside one
 * there is nowhere to say it, and the text is left for the server.
 *
 * @param {HTMLElement} control
 * @param {HTMLFormElement} form
 * @param {boolean} [submitting] - Show the result at the field now
 * @returns {{ control: HTMLElement, field: HTMLElement, message: string } | null}
 */
function checkValueType(control, form, submitting = false) {
  const fits = valueFits(control);
  const field = owningFormField(control);
  const native = /** @type {HTMLInputElement} */ (control);

  const ours = TYPE_ERRORS.get(control);

  if (typeof native.setCustomValidity !== 'function' || !native.validity) {
    if (!field || !submitting) return null;
    if (fits) {
      // The value was put right without an edit the field saw.
      if (ours !== undefined) {
        TYPE_ERRORS.delete(control);
        field.clearError();
        field.validate();
      }
      return null;
    }
    const message = text(form, control, 'data-message-value-type');
    TYPE_ERRORS.set(control, message);
    field.setError(message);
    return { control, field, message };
  }

  const free = !native.validity.customError || native.validationMessage === ours;
  if (!fits && free) {
    const message = text(form, control, 'data-message-value-type');
    native.setCustomValidity(message);
    TYPE_ERRORS.set(control, message);
  } else if (fits && ours !== undefined) {
    if (free) native.setCustomValidity('');
    TYPE_ERRORS.delete(control);
  }
  if (submitting) field?.validate();
  return null;
}

/** The form's controls that state a type, in tree order. */
function getTypedControls(form) {
  return /** @type {HTMLElement[]} */ (listedElements(form)).filter(el => el.hasAttribute('data-value-type') && !el.matches(':disabled'));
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

  // Custom elements held to a data-value-type: their field carries the
  // message until the user edits it, and no validity says so.
  for (const { control, field, message } of TYPE_BLOCKED.get(form) ?? []) {
    if (!field.hasAttribute('data-invalid') || errors.some(e => e.target === control)) continue;
    errors.push({ target: control, label: getLabelText(form, control), message });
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

/**
 * Does this authored summary say something: is it not hidden, with errors
 * in its list? That is how a server renders one, and how the stylesheet
 * knows to show it before any script has run.
 * @param {Element} el - A [data-form-summary]
 */
function isFilledSummary(el) {
  return !el.hasAttribute('hidden') && el.querySelector('[data-summary-list] > li') !== null;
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
 * Its text is the first of these that exists: the server's own messages;
 * the outcome's `data-message-*` attribute on the form; what the author
 * wrote in the region; the default for that attribute.
 *
 * @param {HTMLFormElement} form
 * @param {object} [options]
 * @param {HTMLElement[]} [options.lines] - Messages from the server, one
 *   element per line.
 * @param {keyof typeof DEFAULTS} [options.message] - The attribute that
 *   holds the text for this outcome.
 * @param {boolean} [options.focus] - Move focus to the region, because it
 *   carries the messages. Focus and view then point at one place.
 * @param {boolean} [options.scroll] - When focus is not moved here, bring
 *   the region into view. Off when something beside it already has focus.
 */
function showFormError(form, { lines = [], message = 'data-message-network', focus = false, scroll = true } = {}) {
  const el = getErrorElement(form);
  if (!AUTHORED_ERROR.has(el)) {
    const authored = !el.hasAttribute('data-vb-generated') && el.textContent.trim() !== '';
    AUTHORED_ERROR.set(el, authored ? [...el.childNodes] : null);
  }
  const authored = AUTHORED_ERROR.get(el);

  if (lines.length) {
    el.replaceChildren(...lines);
  } else if (form.hasAttribute(message)) {
    el.textContent = form.getAttribute(message);
  } else if (authored) {
    el.replaceChildren(...authored);
  } else {
    el.textContent = DEFAULTS[message];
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

/**
 * Show an outcome that is not an acceptance. `data-error` on the form
 * names it (F-S2), and the form-level region says what happened: in the
 * server's own words when it answered with a 4xx and sent any (a
 * problem's `detail`), else by the rule showFormError() follows.
 *
 * A 4xx is about the request, and what the server says about it is for the
 * person who made it. A 5xx is the server's own trouble: what it says
 * about that is for its operator ("the database binding is not
 * configured"), so the form's own text is shown.
 *
 * @param {HTMLFormElement} form
 * @param {'invalid' | 'denied' | 'busy' | 'failure'} outcome
 * @param {object} [facts]
 * @param {number} [facts.status] - The response's status, 0 when none arrived
 * @param {unknown} [facts.data] - The parsed JSON body, when there was one
 * @param {boolean} [facts.timedOut] - The time limit passed
 */
function showOutcome(form, outcome, { status = 0, data = undefined, timedOut = false } = {}) {
  if (!form.isConnected) return;
  form.setAttribute('data-error', outcome);
  /** @type {keyof typeof DEFAULTS} */
  let message = OUTCOME_MESSAGE[outcome];
  if (outcome === 'failure' && timedOut) message = 'data-message-timeout';
  else if (outcome === 'failure' && status === 413) message = 'data-message-too-large';
  const said = status >= 400 && status <= 499 ? readErrors(data).form : [];
  showFormError(form, { lines: said.map(errorLine), message });
}

/** Clear data-error and hide the form-level error region. */
function clearErrorStatus(form) {
  form.removeAttribute('data-error');
  const errorEl = /** @type {HTMLElement|null} */ (form.querySelector('[data-form-error]'));
  if (errorEl) errorEl.hidden = true;
}

function resetStatus(form) {
  form.removeAttribute('data-success');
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
  if (!form.isConnected) return;
  form.setAttribute('data-success', '');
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
      if (form.isConnected && form.hasAttribute('data-success')) region.textContent = text(form, null, 'data-message-success');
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
  return /** @type {HTMLElement|null} */ (listedElements(form).find(el =>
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

/**
 * A form's markup asks for something that cannot be sent (the contract's
 * authoring errors). Say so where the author looks, show the form-level
 * error where the user does, and send nothing: sending something else in
 * its place would hide the mistake.
 *
 * @param {HTMLFormElement} form
 * @param {{ error: string, on: Element }} mistake - From checkForm() or planRequest()
 */
function refuseToSend(form, mistake) {
  console.error(`[form-coordinator] data-submit="fetch" cannot send this form: ${mistake.error}. Nothing was sent.`, mistake.on);
  showOutcome(form, 'failure');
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
 * Put a form in its sending state (F-S1): `data-submitting` and
 * `aria-busy="true"` on the form, `aria-disabled` on the submit control.
 * While it lasts, further submits are dropped.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} button - The control that submitted
 * @returns {() => void} Ends the state, and gives back an `aria-busy` the author had set
 */
function hold(form, button) {
  const busyBefore = form.getAttribute('aria-busy');
  form.setAttribute('data-submitting', '');
  form.setAttribute('aria-busy', 'true');
  if (button) button.setAttribute('aria-disabled', 'true');

  const release = () => {
    if (PENDING.get(form) === release) PENDING.delete(form);
    form.removeAttribute('data-submitting');
    if (busyBefore === null) form.removeAttribute('aria-busy');
    else form.setAttribute('aria-busy', busyBefore);
    if (button && button.getAttribute('aria-busy') !== 'true') button.removeAttribute('aria-disabled');
  };
  PENDING.set(form, release);
  return release;
}

/**
 * How long this request may take, in milliseconds (F-L1). 0 means for as
 * long as it takes.
 *
 * `data-timeout` is a number of milliseconds, and it counts for every
 * request the form sends. Anything else written there (nothing, "soon",
 * "-5", "30s") leaves the default: 30 seconds, and none at all for a
 * request with a file selected, because an upload is as slow as the file
 * is large and only the author knows how long is too long.
 *
 * @param {HTMLFormElement} form
 * @param {import('./form-request.js').RequestPlan} plan
 */
function timeLimit(form, plan) {
  const written = (form.getAttribute('data-timeout') ?? '').trim();
  const set = /^\d+(\.\d+)?$/.test(written);
  if (!set && plan.hasFiles) return 0;
  return Math.min(set ? Number(written) : TIMEOUT_MS, MAX_TIMER_MS);
}

/** @param {Element} el */
function isSubmitControl(el) {
  return (el instanceof HTMLButtonElement && el.type === 'submit')
    || (el instanceof HTMLInputElement && (el.type === 'submit' || el.type === 'image'));
}

/**
 * Hold a form back for as long as its server asked (F-O7): at most a
 * minute, and not at all when the answer named no delay. Until then its
 * submit controls are `aria-disabled` and a submit is dropped. When the
 * wait has run its course the form says so, where it said to wait.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} button - The control that submitted
 * @param {number | null} asked - The delay the server asked for, in milliseconds
 */
function holdBack(form, button, asked) {
  if (!form.isConnected) return;
  const delay = Math.min(asked ?? 0, BUSY_MAX_MS);
  if (!(delay > 0)) return;

  // Every control that would send the form, not only the one that was
  // pressed: a second button dropped without a sign would look broken. Not
  // one that closes a dialog, which sends nothing, and not one the author
  // had marked unavailable already, which stays as the author left it.
  const held = /** @type {HTMLElement[]} */ (listedElements(form)).filter(el => isSubmitControl(el)
    && submitMethod(form, el) !== 'dialog' && (el === button || el.getAttribute('aria-disabled') !== 'true'));

  // Other code gives a button back when the request ends (a loading button
  // does). For the length of the wait they stay unavailable.
  const keep = new MutationObserver(() => {
    for (const el of held) if (el.getAttribute('aria-disabled') !== 'true') el.setAttribute('aria-disabled', 'true');
  });
  for (const el of held) {
    el.setAttribute('aria-disabled', 'true');
    keep.observe(el, { attributes: true, attributeFilter: ['aria-disabled'] });
  }

  /** @param {boolean} [over] - The wait ran its course (it was not ended by a new attempt) */
  const end = (over = false) => {
    if (WAITING.get(form)?.end !== end) return;
    WAITING.delete(form);
    clearTimeout(timer);
    keep.disconnect();
    for (const el of held) if (el.getAttribute('aria-busy') !== 'true') el.removeAttribute('aria-disabled');
    // "Wait a moment" is no longer true. The region is an alert, so the
    // new words are announced as well as shown.
    const region = /** @type {HTMLElement | null} */ (form.querySelector('[data-form-error]'));
    if (over && region && !region.hidden && form.getAttribute('data-error') === 'busy') {
      region.textContent = text(form, null, 'data-message-retry');
    }
  };
  const timer = setTimeout(() => end(true), delay);
  WAITING.set(form, { until: Date.now() + delay, end });
}

/**
 * Take the user to the page the server named, as a native form would. The
 * form is held until the page is left, so nothing can be sent twice on the
 * way.
 *
 * A redirect back to this very page is how some servers answer an invalid
 * post, with their own one-time messages. It is not taken as acceptance:
 * the page loads again, but the form is not marked data-success, so a
 * saved draft survives the reload. Nor is a page that asks for a password
 * and does not hold the form: that is a server whose session has ended,
 * and the draft is what brings the user's work back after they sign in.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} button
 * @param {string} target - An absolute http(s) address
 * @param {boolean} [taken] - Does the page the answer led to read as the
 *   server having taken the data?
 */
function followRedirect(form, button, target, taken = true) {
  if (!form.isConnected) return;
  const here = isThisPage(target);
  if (taken && !here) form.setAttribute('data-success', '');
  const release = hold(form, button);
  if (here && new URL(target).hash !== '') {
    // To this page's own address with a fragment, location.assign() only
    // scrolls. The server asked for the page, as it stands after the post.
    history.replaceState(history.state, '', target);
    location.reload();
  } else {
    location.assign(target);
  }
  // If the browser never leaves (the user stays on a "leave this page?"
  // prompt, or stops the load), give the form back.
  setTimeout(() => {
    if (PENDING.get(form) !== release) return;
    release();
    if (form.isConnected && form.hasAttribute('data-success')) showSuccess(form);
  }, NAVIGATION_GRACE_MS);
}

/**
 * Where a `redirect` outcome leads: the address a followed redirect ended
 * on, else the `Location` the answer names, read against the address that
 * answered. Only http and https are places to go: a `Location` of any
 * other scheme (javascript:, data:) is not followed.
 *
 * @param {Response} response
 * @returns {string | null}
 */
function redirectTarget(response) {
  if (response.redirected) return response.url;
  try {
    const target = new URL(response.headers.get('location') ?? '', response.url);
    return target.protocol === 'http:' || target.protocol === 'https:' ? target.href : null;
  } catch {
    return null;
  }
}

/**
 * What of an HTML answer takes the form's place (F-R1, F-R2): the element
 * with the form's id; failing that what is in the page's <main>; failing
 * that what is in its <body>. For a fragment that is all of it.
 *
 * The HTML is the application's own, so nothing is sanitised, but it is
 * not a page that loads: its scripts are taken out (F-R4), and what it
 * keeps in <noscript> for a browser without script goes back to being
 * text, as it is in any page where script runs. (A parser with scripting
 * off, which is how an answer is parsed, reads that markup as elements: a
 * hidden field in it would have become a field of the form.)
 *
 * @param {Document} doc - The answer, parsed
 * @param {string | null} id - The form's own id attribute
 * @param {string} [url] - The address that answered ('' when it has none)
 * @returns {{ nodes: Node[], containsForm: boolean, empty: boolean, base: string }}
 *   The nodes, still in `doc`. `empty`: there is nothing in them to show.
 *   `base`: the address the answer's own relative addresses are read
 *   against (its <base href>, else the address that answered).
 */
function contentOf(doc, id, url = '') {
  const base = baseOf(doc, url);
  const same = id ? doc.getElementById(id) : null;
  const root = same ?? doc.querySelector('main') ?? doc.body;
  if (!root) return { nodes: [], containsForm: false, empty: true, base };
  for (const script of root.querySelectorAll('script')) script.remove();
  for (const el of root.querySelectorAll('noscript')) el.textContent = el.innerHTML;
  const nodes = same ? [same] : [...root.childNodes];
  const says = (/** @type {Node} */ node) => node.nodeType === Node.ELEMENT_NODE
    || (node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '');
  return { nodes, containsForm: same !== null, empty: !nodes.some(says), base };
}

/**
 * Does one of these nodes, or anything in one, match?
 * @param {Node[]} nodes
 * @param {string} selector
 */
function holds(nodes, selector) {
  return nodes.some(node => node.nodeType === Node.ELEMENT_NODE
    && (/** @type {Element} */ (node).matches(selector) || /** @type {Element} */ (node).querySelector(selector) !== null));
}

/**
 * Does this content ask the user to sign in: is there a password field in
 * it? A server whose session has ended often answers a post with its
 * sign-in page, and some send it with a 200. Such a page is not the server
 * taking the data.
 * @param {Node[]} nodes
 */
function asksToSignIn(nodes) {
  return holds(nodes, 'input[type="password"]');
}

/**
 * Does this content show an error, in the markup the form itself uses for
 * one: a control or a field marked invalid, a summary that lists errors,
 * or a form-level error region that is shown? Then the server refused the
 * data, whatever status it sent: many frameworks render an invalid form
 * again with a 200.
 * @param {Node[]} nodes
 */
function showsError(nodes) {
  if (holds(nodes, '[aria-invalid="true"], [data-invalid]')) return true;
  const all = (/** @type {string} */ selector) => nodes.flatMap(node => (node.nodeType === Node.ELEMENT_NODE
    ? [.../** @type {Element} */ (node).querySelectorAll(selector), ...(/** @type {Element} */ (node).matches(selector) ? [/** @type {Element} */ (node)] : [])]
    : []));
  return all('[data-form-summary]').some(isFilledSummary)
    || all('[data-form-error]:not([hidden])').some(el => (el.textContent ?? '').trim() !== '');
}

/**
 * What an answer's relative addresses are read against: its own
 * <base href>, else the address that answered.
 * @param {Document} doc - The answer, parsed
 * @param {string} url - The address that answered ('' when it has none)
 */
function baseOf(doc, url) {
  try {
    const written = doc.querySelector('base[href]')?.getAttribute('href');
    return written != null && url ? new URL(written, url).href : url;
  } catch {
    return url; // a <base> that is not an address changes nothing
  }
}

/**
 * Where a form posts, as the browser reads its action: against the
 * document's base, and to the document's own address when it has none.
 *
 * @param {Element} formEl
 * @param {string} base - What the document's relative addresses are read against
 * @param {string} url - The document's own address
 * @returns {string} The address without its fragment; '' when there is none to give
 */
function postsTo(formEl, base, url) {
  const written = formEl.getAttribute('action')?.trim() ?? '';
  try {
    const address = written === '' ? new URL(url) : new URL(written, base);
    address.hash = '';
    return address.href;
  } catch {
    return '';
  }
}

/**
 * Is this form of an answer the page's form again: does it post to the
 * same address? Another form in the page (a search box in its header) is
 * not this one. The address is compared as the browser reads it, so
 * `action="save"` in the page that answered from /profile/save is the
 * form whose action is `/profile/save`, and a form with no action at all
 * posts to the page it is in.
 *
 * @param {HTMLFormElement} form - The form in the page
 * @param {Element} other - A form in the answer
 * @param {string} base - What the answer's relative addresses are read against
 * @param {string} url - The address that answered ('' when it has none)
 */
function isFormAgain(form, other, base, url) {
  // An answer with no address of its own (a Response made by script): as written.
  if (!url) return other.getAttribute('action') === form.getAttribute('action');
  const mine = postsTo(form, document.baseURI, document.URL);
  return mine !== '' && postsTo(other, base || url, url) === mine;
}

/**
 * Does this page hold the form again?
 * @param {Document} doc
 * @param {HTMLFormElement} form
 * @param {string} url - The address that answered
 */
function holdsFormAgain(doc, form, url) {
  const base = baseOf(doc, url);
  return [...doc.querySelectorAll('form')].some(other => isFormAgain(form, other, base, url));
}

/** Which of the two hints below the console has had, once each for a page. */
const notFoundSaid = { none: false, other: false };
/**
 * Say, once for a page, why a form was not re-rendered in place: the
 * server sent it back rendered again (the answer holds a form with the
 * same action), and it could not be found there, because the form has no
 * id or the answer has nothing with that id.
 * A redirect that fetch followed is left out: the page then loads again,
 * which needs no id.
 *
 * @param {HTMLFormElement} form
 * @param {Response} response
 * @param {string | null} id - The form's own id attribute
 */
function hintNotFound(form, response, id) {
  const kind = id ? 'other' : 'none';
  if (notFoundSaid[kind] || (response.redirected && response.ok)) return;
  notFoundSaid[kind] = true;
  const done = response.ok
    ? 'what is in the page\'s <main> was put in the form\'s place'
    : 'the page was not shown';
  const why = id
    ? `nothing in it has id="${id}"`
    : 'the form has no id to be found by in it';
  const fix = id
    ? 'Keep the form\'s id in the page the server renders'
    : 'Give the form an id, and keep it in the page the server renders';
  console.warn(`[form-coordinator] The server answered ${response.status} with a page that holds this form again, and ${why}, so ${done}. ${fix}, to have the form itself re-rendered in place.`, form);
}

/**
 * An HTML answer as a document, or null when it cannot be one: XHTML that
 * is not well formed, or a page whose policy does not let script parse
 * HTML (Trusted Types). The answer is then not rendered, and its status
 * says what it can.
 *
 * XHTML is parsed as XML. Read as HTML, an empty element written short
 * (`<textarea/>`) would take the rest of the form for its content.
 *
 * @param {string} body
 * @param {string | null} type - The answer's content type
 * @returns {Document | null}
 */
function parseAnswer(body, type) {
  try {
    const xml = isXhtmlType(type);
    const doc = new DOMParser().parseFromString(body, xml ? 'application/xhtml+xml' : 'text/html');
    // XML that is not well formed gives a document that says so, in place of the page.
    if (xml && doc.querySelector('parsererror')) throw new SyntaxError('the XHTML is not well formed');
    return doc;
  } catch (error) {
    console.warn('[form-coordinator] The HTML answer could not be parsed, so it is not rendered, and its status decides what is shown.', error);
    return null;
  }
}

/**
 * What an answer means for the form, and what of it would be shown
 * (steps 4 and 5 of fetchSubmit).
 *
 * @param {HTMLFormElement} form
 * @param {import('./form-request.js').RequestPlan} plan
 * @param {Response} response
 * @param {string} body - The answer's body, read to its end
 * @returns {{ outcome: ReturnType<typeof classify>, data: unknown, content: ReturnType<typeof contentOf> }}
 */
function readAnswer(form, plan, response, body) {
  const type = response.headers.get('content-type');
  const html = isHtmlType(type);
  const json = isJsonType(type);
  const sameOrigin = isSameOrigin(response.url, location.origin);

  /** @type {unknown} */
  let data;
  if (json) {
    try {
      data = JSON.parse(body);
    } catch {
      data = undefined; // said to be JSON, and is not
    }
  }

  // An answer is parsed only where it may be rendered: the form asked for
  // HTML, and the HTML is the application's own (F-O3, F-O10). The form's
  // id is read as an attribute: a control named "id" would stand in for
  // the property.
  const id = form.getAttribute('id');
  /** @type {ReturnType<typeof contentOf>} */
  let content = { nodes: [], containsForm: false, empty: true, base: '' };
  if (html && sameOrigin && plan.response === 'html') {
    const doc = parseAnswer(body, type);
    if (doc) {
      // Before contentOf() takes anything out of the page.
      const again = holdsFormAgain(doc, form, response.url);
      content = contentOf(doc, id, response.url);
      if (again && !content.containsForm) hintNotFound(form, response, id);
    }
  }

  const outcome = classify({
    status: response.status,
    redirected: response.redirected,
    html,
    json,
    location: response.headers.get('location'),
    retryAfter: response.headers.get('retry-after'),
    mode: plan.response,
    sameOrigin,
    containsForm: content.containsForm,
    empty: content.empty,
  });
  return { outcome, data, content };
}

/** Is this element laid out: could a person see it, and focus reach it? */
const isRendered = (/** @type {Element} */ el) => el.getClientRects().length > 0;

/**
 * Make a form that arrived post where it would in a page loaded from the
 * answer. With script off the page would now be the one that answered: a
 * form with no action posts to that address, and a relative action is read
 * against it. Here both would be read against this page's address, which
 * is another one whenever the form posts somewhere else than to its page.
 *
 * @param {HTMLFormElement} arriving
 * @param {string} base - What the answer's relative addresses are read against
 * @param {string} url - The address that answered
 */
function resolveAddresses(arriving, base, url) {
  const fix = (/** @type {Element} */ el, /** @type {string} */ attr) => {
    const written = el.getAttribute(attr)?.trim() ?? '';
    try {
      // No address written means the document's own, whatever its <base> says.
      const theirs = written === '' ? new URL(url) : new URL(written, base);
      const ours = written === '' ? new URL(document.URL) : new URL(written, document.baseURI);
      if (written === '') theirs.hash = ours.hash = '';
      if (theirs.href !== ours.href) el.setAttribute(attr, theirs.href);
    } catch {
      // Not an address: left as written, for checkForm() to report.
    }
  };
  fix(arriving, 'action');
  for (const button of arriving.querySelectorAll('[formaction]')) fix(button, 'formaction');
}

/**
 * What a screen reader would be told on landing here, for when focus is
 * not moved and the words are announced instead.
 * @param {HTMLElement} el
 */
function wordsOf(el) {
  let said = el.textContent ?? '';
  if (el.matches('input, select, textarea')) {
    const control = /** @type {HTMLInputElement} */ (el);
    const described = (control.getAttribute('aria-describedby') ?? '').split(/\s+/)
      .map(id => (id && document.getElementById(id)?.textContent) || '').join(' ');
    said = `${control.labels?.[0]?.textContent ?? control.getAttribute('aria-label') ?? ''} ${described}`;
  }
  return said.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/**
 * Put an HTML answer in the form's place (F-R1 to F-R7). The observers
 * that enhance a form added to the page enhance the one that arrives.
 *
 * Whether the server took the data is read from more than its status.
 * Taken means a 2xx that no redirect led to (a page a redirect led to may
 * be the server's answer to a post it refused), that shows no error (many
 * frameworks render an invalid form again with a 200), and that is not a
 * sign-in page put where the form was. Only then is the form that goes
 * marked data-success, on which draft autosave clears. Refused means a
 * status that is not a 2xx, or an error shown: the files the user had
 * chosen then go with them to the form that arrives.
 *
 * @param {HTMLFormElement} form - The form that goes
 * @param {ReturnType<typeof contentOf>} content - What takes its place
 * @param {Response} response
 */
function replaceForm(form, content, response) {
  if (!form.isConnected) return;
  const { ok } = response;
  const direct = !response.redirected;

  let incoming = content.nodes.map(node => document.importNode(node, true));
  // An answer that is only text (`echo "Thanks"`): text can take neither
  // focus nor a role, so it is given a paragraph that can.
  if (!incoming.some(node => node.nodeType === Node.ELEMENT_NODE)) {
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.append(...incoming);
    incoming = [status];
  }
  const elements = /** @type {HTMLElement[]} */ (incoming.filter(node => node.nodeType === Node.ELEMENT_NODE));
  /** Every element that arrives and matches, in document order. */
  const all = (/** @type {string} */ selector) => elements.flatMap(el => /** @type {HTMLElement[]} */ (
    [...(el.matches(selector) ? [el] : []), ...el.querySelectorAll(selector)]));

  // The form again, when the answer holds it: the one with its id, else
  // the one that posts where it posts.
  const id = form.getAttribute('id');
  const forms = /** @type {HTMLFormElement[]} */ (all('form'));
  const again = (id ? forms.find(other => other.getAttribute('id') === id) : undefined)
    ?? forms.find(other => isFormAgain(form, other, content.base, response.url))
    ?? null;

  const said = showsError(incoming);
  const refused = !ok || said;
  if (ok && direct && !said && !(again === null && asksToSignIn(incoming))) form.setAttribute('data-success', '');

  // No redirect led here, so the server rendered this form for the data it
  // was sent: draft autosave does not put an older draft back over it. (A
  // page a redirect led to is rendered as for any visit, and there the
  // draft is the only copy of the user's work.) Only this form: another
  // form in the page has a draft of its own.
  if (direct && again) again.setAttribute('data-vb-rerendered', '');

  if (content.base && response.url) for (const arriving of forms) resolveAddresses(arriving, content.base, response.url);

  // F-R6. A full reload would lose the files; here each FileList is given
  // to the input that stands where its own stood among those of its name.
  // Only after a refusal: files the server has taken are not offered to it
  // a second time.
  if (refused) {
    const named = (/** @type {Element[]} */ list, /** @type {string | null} */ name) => list.filter(el => el.getAttribute('name') === name);
    const mine = /** @type {HTMLInputElement[]} */ (listedElements(form)).filter(el => el.type === 'file');
    const fresh = again ? [...again.querySelectorAll('input[type="file"]')] : all('input[type="file"]');
    for (const input of mine) {
      if (!input.files?.length) continue;
      const name = input.getAttribute('name');
      const target = /** @type {HTMLInputElement | undefined} */ (named(fresh, name)[named(mine, name).indexOf(input)]);
      if (target) {
        try {
          target.files = input.files;
        } catch {
          /* ignore read-only FileList assignments in restricted environments */
        }
      }
    }
  }

  // Focus is moved only from the form that goes, or from nowhere: a user
  // who has gone on to something else is not pulled out of it.
  const active = document.activeElement;
  const mayFocus = !active || active === document.body || active === document.documentElement
    || form.contains(active) || listedElements(form).includes(active);

  form.replaceWith(...incoming);

  // A refusal that brings the form back and says nothing of its own (its
  // message was beside the form, or the page had none) must not end in
  // silence: the form says it, in the words for what the status means.
  /** @type {HTMLElement | null} */
  let region = null;
  const speaks = all('[role="alert"], [role="status"]').some(el => !el.closest('[hidden]') && (el.textContent ?? '').trim() !== '');
  if (!ok && again && !said && !speaks) {
    const meant = classify({
      status: response.status, redirected: false, html: false, json: true, location: null,
      retryAfter: response.headers.get('retry-after'), mode: 'none', sameOrigin: true, containsForm: false,
    });
    if (meant === 'invalid' || meant === 'denied' || meant === 'busy' || meant === 'failure') {
      showOutcome(again, meant, { status: response.status });
      region = again.querySelector('[data-form-error]');
    }
  }

  // F-R7. What was attached to the form that went (a listener, a widget,
  // what a script had learned about it) can be attached again from here.
  (again ?? elements[0]).dispatchEvent(new CustomEvent('vb:rerender', {
    bubbles: true,
    detail: { form, replacement: again, response },
  }));

  // F-R5: what the coordinator had to say itself; failing that the visible
  // error summary; failing that the first control marked invalid; failing
  // that an element with autofocus; failing that the first heading or
  // status region that says something. Failing all of those, the first
  // element that arrived: the form that had focus is gone, and focus is not
  // left on nothing. A form is no place to land (it has no name to be read
  // out), so for a form it is its first control. The move is also what
  // announces the change.
  const first = elements.find(isRendered);
  const target = region
    ?? all('[data-form-summary]').filter(isFilledSummary).find(isRendered)
    ?? all('[aria-invalid="true"]').find(isFocusable)
    ?? all('[autofocus]').find(isFocusable)
    ?? all('h1, h2, h3, h4, h5, h6, [role="heading"], [role="status"], [role="alert"]').find(el => isRendered(el) && (el.textContent ?? '').trim() !== '')
    ?? (first?.localName === 'form'
      ? /** @type {HTMLElement[]} */ ([...first.querySelectorAll('input:not([type="hidden"]), select, textarea, button, a[href]')]).find(isFocusable) ?? first
      : first);
  if (!target) return;
  if (!mayFocus) {
    const words = wordsOf(target);
    if (words) announce(words, { root: target.closest('dialog[open]') ?? undefined });
    return;
  }
  target.focus();
  if (!target.contains(document.activeElement)) {
    target.setAttribute('tabindex', '-1');
    target.focus();
  }
}

/**
 * Show what a submission came to (the rendering half of the contract's
 * section 7). The form has been released by now.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} button
 * @param {ReturnType<typeof classify>} outcome
 * @param {object} facts
 * @param {Response | null} facts.response - null when no answer arrived
 * @param {unknown} facts.data - The parsed JSON body, when there was one
 * @param {boolean} [facts.timedOut] - No answer arrived because the time limit passed
 * @param {ReturnType<typeof contentOf>} facts.content - What of an HTML answer would be shown
 */
function renderOutcome(form, button, outcome, { response, data, timedOut = false, content }) {
  const status = response?.status ?? 0;
  if (outcome === 'redirect' && response) {
    const target = redirectTarget(response);
    if (target) {
      followRedirect(form, button, target, !asksToSignIn(content.nodes));
      return;
    }
    outcome = 'success'; // a 2xx that names nowhere a page can go
  }
  switch (outcome) {
    case 'content':
      if (response) replaceForm(form, content, response);
      return;
    case 'success':
      // 205 Reset Content: the server asks for the form to be emptied.
      if (status === 205) HTMLFormElement.prototype.reset.call(form);
      showSuccess(form);
      return;
    case 'invalid':
      // Each message at its field, the rest in the form-level region. An
      // answer with nothing readable in it still says the data was refused.
      if (mapServerErrors(form, readErrors(data))) return;
      showOutcome(form, 'invalid', { status });
      return;
    case 'busy':
      showOutcome(form, 'busy', { status, data });
      holdBack(form, button, retryDelay(response?.headers.get('retry-after') ?? null));
      return;
    case 'denied':
    case 'failure':
      showOutcome(form, outcome, { status, data, timedOut });
      return;
    default:
  }
}

/**
 * Send the form as the request its markup asks for, and show what came of
 * it (src/lib/form-request.js holds the rules of both halves). In order:
 *
 *  1. the sending state;
 *  2. the plan, the Request, and vb:request;
 *  3. fetch(): no answer is the outcome `failure`;
 *  4. the whole body, as text, and as JSON when its type says so;
 *  5. classify();
 *  6. the form is released;
 *  7. vb:response, which a listener may cancel to render the outcome itself;
 *  8. the outcome is rendered.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement|null} submitter
 */
async function fetchSubmit(form, submitter) {
  const button = submitter ?? defaultButton(form);
  const release = hold(form, button);

  /** @type {import('./form-request.js').RequestPlan} */
  let plan;
  /** @type {Request} */
  let request;
  try {
    // The form data set is built here, after vb:beforesubmit, so a field a
    // listener added (bot protection does) is part of the request.
    const planned = planRequest(form, submitter);
    if ('error' in planned) {
      release();
      refuseToSend(form, planned);
      return;
    }
    plan = planned;
    for (const warning of plan.warnings) console.warn(`[form-coordinator] ${warning}`, form);
    request = toRequest(plan);
  } catch (error) {
    release();
    refuseToSend(form, { error: `its request could not be built (${error instanceof Error ? error.message : error})`, on: form });
    return;
  }

  // vb:request: the place to add a header, or to replace what is sent.
  // Cancelling it stops here. Nothing was sent, so nothing is reported.
  const detail = { form, submitter, request };
  const asking = new CustomEvent('vb:request', { bubbles: true, cancelable: true, detail });
  form.dispatchEvent(asking);
  if (asking.defaultPrevented) {
    release();
    return;
  }
  if (!(detail.request instanceof Request)) {
    release();
    refuseToSend(form, { error: 'a vb:request listener left something that is not a Request', on: form });
    return;
  }

  // One controller covers the request and the reading of its body, so the
  // time limit ends either. A request a vb:request listener put in place
  // may have a signal of its own: that one still stops it too.
  const controller = new AbortController();
  const theirs = detail.request.signal;
  const stop = () => controller.abort();
  if (theirs.aborted) stop();
  else theirs.addEventListener('abort', stop, { once: true });

  let timedOut = false;
  const limit = timeLimit(form, plan);
  const limitTimer = limit > 0
    ? setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, limit)
    : undefined;
  // A request still pending after a second is said to be (F-S1). In a modal
  // dialog the words go inside it: everything outside is inert there.
  const noticeTimer = setTimeout(() => {
    if (!form.isConnected) return;
    announce(text(form, null, 'data-message-sending'), { root: form.closest('dialog[open]') ?? undefined });
  }, SENDING_NOTICE_MS);

  /** @type {Response | null} */
  let response = null;
  let body = '';
  try {
    response = await fetch(detail.request, { signal: controller.signal });
    // A body can be read once, so it is read here, to its end, and in the
    // encoding it names: response.text() reads every page as UTF-8.
    body = decodeBody(new Uint8Array(await response.arrayBuffer()), response.headers.get('content-type'));
  } catch (error) {
    response = null;
    if (timedOut) {
      console.warn(`[form-coordinator] No answer arrived within ${limit} ms, so the request was abandoned. data-timeout on the form sets the limit.`, form);
    } else {
      // The browser reports a failed connection itself. This line is for
      // the rest: a vb:request listener that used up the request's body,
      // for one (a listener that needs the body reads request.clone()).
      console.warn('[form-coordinator] The request could not be sent, or its answer could not be read.', error);
    }
  } finally {
    clearTimeout(limitTimer);
    clearTimeout(noticeTimer);
    theirs.removeEventListener('abort', stop);
  }

  /** @type {ReturnType<typeof classify>} */
  let outcome = 'failure';
  /** @type {unknown} */
  let data;
  /**
   * What of an HTML answer would take the form's place.
   * @type {ReturnType<typeof contentOf>}
   */
  let content = { nodes: [], containsForm: false, empty: true, base: '' };
  // Hold an internal settling lock across the microtask + vb:response dispatch
  // until renderOutcome() installs any holdBack() / followRedirect() lock, so
  // concurrent submits cannot slip past release() and collide with rendering
  // while vb:response listeners still observe !form.hasAttribute('data-submitting').
  SETTLING.add(form);
  try {
    try {
      if (response) ({ outcome, data, content } = readAnswer(form, plan, response, body));
    } catch (error) {
      // Nothing above is expected to throw. Should it, the form is not left
      // in its sending state for good: the status says what it can.
      console.error('[form-coordinator] The answer could not be read.', error);
      outcome = response?.ok ? 'success' : 'failure';
    } finally {
      release();
    }

    // What watches the sending state acts on its end a moment later (a
    // loading button gives its label back when data-submitting goes). Let it,
    // so that a listener finds the form and its button as they will stay.
    await Promise.resolve();

    // vb:response: once for every request that was sent, after the form is
    // released and before anything is shown. It is the place to take over
    // rendering: a listener that cancels it has shown the outcome itself, so
    // nothing more is done here (no state, no message, no wait, no redirect).
    // The body was read above, a body can be read only once, and so it is
    // passed on: `text`, and `data` when the answer was JSON. `timedOut` tells
    // the time limit from a connection that failed.
    const settled = new CustomEvent('vb:response', {
      bubbles: true,
      cancelable: true,
      detail: { form, submitter, request: detail.request, response, outcome, text: body, data, timedOut },
    });
    form.dispatchEvent(settled);
    if (settled.defaultPrevented) return;

    renderOutcome(form, button, outcome, { response, data, timedOut, content });
  } finally {
    SETTLING.delete(form);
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
 * Take back every message about the last attempt: what the server said
 * (F-X4), and what a field holds, whether the coordinator gave it the
 * message or the server rendered it into the field (F-K1).
 * @param {HTMLFormElement} form
 */
function forgetLastAttempt(form) {
  clearServerErrors(form);
  for (const ff of getFormFields(form)) if (ff.error) ff.clearError();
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
 * Mark a control outside <form-field> with a server's message:
 * aria-invalid, and a pointer to its line in the form-level region when it
 * has one. Editing any control of that name takes the message back, and so
 * does the next submit or a reset.
 *
 * With `blocking` the message is the control's custom validity too, which
 * is how the summary comes to list it. That is for a form the coordinator
 * validates: it takes the message back before it checks the next attempt.
 * Where the browser validates, a custom validity would stop that attempt
 * before any script heard of it, so there the message is shown and held,
 * and is nobody's validity.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLInputElement} control - The control that carries the message
 * @param {Element[]} group - Every control of that name (a radio group has several)
 * @param {string} message
 * @param {HTMLElement|null} line - The control's line in the form-level region
 * @param {boolean} [blocking]
 */
function markServerError(form, control, group, message, line, blocking = true) {
  if (blocking) control.setCustomValidity(message);
  control.setAttribute('aria-invalid', 'true');
  MARKED.add(control);
  if (line) setDescribedBy(control, line.id, true);

  const undo = () => {
    for (const el of group) {
      el.removeEventListener('input', undo);
      el.removeEventListener('change', undo);
    }
    SERVER_ERRORS.get(form)?.delete(undo);
    if (blocking) control.setCustomValidity('');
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
 * A message finds its controls by path (F-X3): the server's key and the
 * control's name both reduce to one path, so `#/customer/email`,
 * `customer.email` and `Customer.Email` all find `customer[email]`. When
 * no control has the path and it ends in numbers, the numbers are dropped
 * and it is tried once more: `#/lists/0` finds the `lists[]` group.
 *
 * Nothing is dropped. Messages are always set as text, never as HTML.
 *
 * @param {HTMLFormElement} form
 * @param {ReturnType<typeof readErrors>} read - The messages, from readErrors()
 * @returns {boolean} false when there was no message to show
 */
function mapServerErrors(form, read) {
  if (read.fields.length === 0 && read.form.length === 0) return false;

  const summary = /** @type {any} */ (form)._vbSummary;
  // Where the browser validates the form (data-submit without
  // data-validate), it does so before any submit event. A message made the
  // control's validity there would stop the next attempt before the
  // coordinator heard of it, however the attempt started (a click, Enter,
  // requestSubmit()). So there a message is shown and held, and is not a
  // validity: a server's word about the last attempt never stops the next.
  const blocking = form.hasAttribute('novalidate');
  // The problem's own words lead (F-X4).
  /** @type {HTMLElement[]} */
  const lines = read.form.map(errorLine);
  /** The first control a message was put at, for focus when nothing else takes it. */
  /** @type {HTMLElement | null} */
  let firstAt = null;

  const named = /** @type {any[]} */ (listedElements(form))
    .filter(el => controlName(el) !== '' && !isButton(el))
    .map(el => ({ el, path: keyPath(controlName(el)) }));
  const controlsAt = (/** @type {string} */ path) => named.filter(entry => entry.path === path).map(entry => entry.el);

  /** @type {Map<any, { kind: 'field' | 'control', target: any, controls: any[], messages: string[] }>} */
  const grouped = new Map();
  /** @type {Array<{ kind: 'field' | 'control', target: any, controls: any[], messages: string[] } | { kind: 'line', text: string }>} */
  const items = [];

  for (const { path, message } of read.fields) {
    let controls = controlsAt(path);
    if (controls.length === 0) {
      const group = path.replace(/(\.\d+)+$/, '');
      if (group !== path) controls = controlsAt(group);
    }

    const formField = controls.map(el => owningFormField(el)).find(Boolean);
    if (formField) {
      let entry = grouped.get(formField);
      if (!entry) {
        entry = { kind: 'field', target: formField, controls, messages: [] };
        grouped.set(formField, entry);
        items.push(entry);
      }
      entry.messages.push(message);
      continue;
    }

    const control = controls.find(el => el.willValidate && typeof el.setCustomValidity === 'function');
    if (control) {
      let entry = grouped.get(control);
      if (!entry) {
        entry = { kind: 'control', target: control, controls, messages: [] };
        grouped.set(control, entry);
        items.push(entry);
      }
      entry.messages.push(message);
      continue;
    }

    const shown = controls.find(el => el.type !== 'hidden');
    items.push({ kind: 'line', text: shown ? `${getLabelText(form, shown)}: ${message}` : message });
  }

  for (const item of items) {
    if (item.kind === 'line') {
      lines.push(errorLine(item.text));
      continue;
    }
    const combined = item.messages.join(' ');
    if (item.kind === 'field') {
      const formField = item.target;
      formField.setError(combined, { blocking });
      firstAt ??= formField.input;
      // Clear custom validity on next edit across all controls in the group,
      // and detach listeners when clearServerErrors() runs on reset/resubmit.
      const sources = item.controls.length ? item.controls : (formField.input ? [formField.input] : []);
      const undo = () => {
        for (const el of sources) {
          el.removeEventListener('input', undo);
          el.removeEventListener('change', undo);
        }
        SERVER_ERRORS.get(form)?.delete(undo);
        formField.clearError();
      };
      for (const el of sources) {
        el.addEventListener('input', undo);
        el.addEventListener('change', undo);
      }
      rememberServerError(form, undo);
      continue;
    }
    const control = item.target;
    // The summary lists a control by its validity. A message that is not
    // one has its line in the form-level region instead.
    const line = summary && blocking ? null : errorLine(`${getLabelText(form, control)}: ${combined}`);
    markServerError(form, control, item.controls, combined, line, blocking);
    firstAt ??= control;
    if (line) lines.push(line);
  }

  form.setAttribute('data-error', 'invalid');
  const inSummary = summary && collectErrors(form).length > 0;
  if (inSummary) updateSummary(form, summary, { focus: true });

  if (lines.length) {
    // The region takes focus when it carries the messages, so that focus
    // and view point at one place. Beside a focused summary it is shown.
    showFormError(form, { lines, focus: !inSummary, scroll: false });
  } else if (!inSummary) {
    (firstInvalidControl(form) ?? (firstAt && isFocusable(firstAt) ? firstAt : null))?.focus();
  }
  return true;
}

function submitNatively(form, submitter) {
  if (NATIVE_PENDING.has(form)) return;
  NATIVE_PENDING.add(form);
  // The submission algorithm is not re-entrant while submit events are
  // firing, so requestSubmit() has to wait for the current dispatch to end.
  setTimeout(() => {
    NATIVE_PENDING.delete(form);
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

/**
 * Take over the marks a server rendered into a form outside <form-field>
 * (a field holds its own, F-K1). They say what was wrong with the last
 * attempt, so they go the way a message from a JSON answer goes: at an
 * edit, at the next submit, at a reset. Left alone they stayed for good,
 * and one on a group stopped every later submit.
 *
 *  - A fieldset marked data-invalid that the coordinator does not judge
 *    itself (it has no data-min-checked or data-max-checked): the mark,
 *    and the text of its own <output>.
 *  - A control marked aria-invalid="true": the mark, and the text of the
 *    <output class="error"> it points at.
 *  - A form-level error region that is shown: its text is the server's
 *    word about that attempt, not the form's standing text for a failure.
 *
 * @param {HTMLFormElement} form
 */
function adoptServerMarks(form) {
  /**
   * @param {Element[]} sources - Where an edit takes the mark back
   * @param {() => void} takeBack
   */
  const hold = (sources, takeBack) => {
    const undo = () => {
      for (const el of sources) {
        el.removeEventListener('input', undo);
        el.removeEventListener('change', undo);
      }
      SERVER_ERRORS.get(form)?.delete(undo);
      takeBack();
    };
    for (const el of sources) {
      el.addEventListener('input', undo);
      el.addEventListener('change', undo);
    }
    rememberServerError(form, undo);
  };

  const judged = new Set(groupFieldsets(form));
  for (const fs of form.querySelectorAll('fieldset[data-invalid]')) {
    if (judged.has(fs)) continue;
    hold([fs], () => {
      fs.removeAttribute('data-invalid');
      const output = fs.querySelector(':scope > output');
      if (output) output.textContent = '';
    });
  }

  const listed = /** @type {any[]} */ (listedElements(form));
  for (const control of listed) {
    if (control.getAttribute('aria-invalid') !== 'true' || control.closest('form-field') || isButton(control)) continue;
    const output = findErrorOutput(control);
    const group = control.type === 'radio'
      ? listed.filter(el => el.type === 'radio' && controlName(el) === controlName(control))
      : [control];
    // From here on the mark is one of the coordinator's own.
    MARKED.add(control);
    hold(group, () => {
      if (output) output.textContent = '';
      // A control the browser itself finds invalid keeps its mark.
      if (control.validity?.valid === false) return;
      control.removeAttribute('aria-invalid');
      MARKED.delete(control);
    });
  }

  const region = /** @type {HTMLElement | null} */ (form.querySelector('[data-form-error]'));
  if (region && !region.hidden && (region.textContent ?? '').trim() !== '' && !AUTHORED_ERROR.has(region)) {
    AUTHORED_ERROR.set(region, null);
  }
}

function enhanceForm(form) {
  // By the element, not by its attribute: a copy made with cloneNode()
  // carries data-vb-enhanced and has none of the listeners.
  if (ENHANCED.has(form)) return;
  ENHANCED.add(form);

  // With data-validate the coordinator validates, so the browser must not.
  // With data-submit alone the browser's validation and messages stay.
  if (form.hasAttribute('data-validate')) form.setAttribute('novalidate', '');
  form.setAttribute('data-vb-enhanced', '');

  const summary = findSummary(form);
  /** @type {any} */ (form)._vbSummary = summary;
  if (summary) bindSummaryLinks(summary);
  // A summary the server rendered (not hidden, and listing errors) is shown
  // as it stands. It is the server's account of the last attempt, so it is
  // left alone until the next submit rewrites or clears it.
  if (summary?.type === 'authored' && isFilledSummary(summary.el)) summary.el.setAttribute('data-state-visible', '');

  for (const field of getMatchFields(form)) {
    field.addEventListener('input', () => checkMatch(field, form));
    field.addEventListener('blur', () => checkMatch(field, form));
    findMatchTarget(field, form)?.addEventListener('input', () => checkMatch(field, form));
  }

  for (const fs of groupFieldsets(form)) {
    fs.addEventListener('change', () => checkFieldset(form, fs));
  }

  adoptServerMarks(form);

  // A value that is already there when the form arrives (rendered by the
  // server, restored by the browser) is held to its type from the start,
  // as a native constraint would hold it: a wizard step, for one, asks
  // each control whether it is valid before the form is ever submitted.
  for (const control of getTypedControls(form)) checkValueType(control, form);

  form.addEventListener('submit', (e) => {
    // Second pass from our own requestSubmit(): let the browser submit.
    if (BYPASS.has(form)) {
      BYPASS.delete(form);
      return;
    }
    e.preventDefault();

    const submitter = /** @type {HTMLElement|null} */ (/** @type {SubmitEvent} */ (e).submitter ?? null);
    // method="dialog" (on the form, or as formmethod on the pressed button:
    // a dialog's Cancel) is the browser's own. It closes the dialog and
    // sends nothing, so in every mode the browser is handed the submission.
    const closesDialog = submitMethod(form, submitter) === 'dialog';

    // In-flight guard: one request per submission. While a fetch-mode
    // request is pending, a second submit is dropped whichever way it
    // arrives (Enter, another button, script). aria-disabled on the button
    // stops none of those. A dialog's Cancel is not a second request: the
    // dialog closes, the request goes on, and what comes of it is shown in
    // the form. (An upload has no time limit, and a touch screen has no
    // Escape: without this a stalled one would hold the user in the dialog.)
    const sending = form.hasAttribute('data-submitting') || SETTLING.has(form) || NATIVE_PENDING.has(form);
    if (sending && !closesDialog) return;

    // The server asked for a pause (F-O7): until it is over the form is not
    // sent again. A dialog's Cancel is not held back by that either.
    const waiting = WAITING.get(form);
    const held = waiting !== undefined && waiting.until > Date.now();
    if (held && !closesDialog) return;

    // Closing the dialog over a pending request or a pause is not a new
    // attempt: the pause goes on, and so does what the form says about the
    // last attempt.
    if (!held && !sending) {
      waiting?.end();
      resetStatus(form);
      // What the server said was about the last attempt. This is a new one.
      forgetLastAttempt(form);
    }

    // formnovalidate on the submitter skips validation, as it does natively
    // (the form itself carries novalidate, so the browser can't do it).
    const skip = !!submitter?.hasAttribute('formnovalidate');

    /** Custom elements whose value does not fit its type: no validity says so. */
    let mistyped = [];
    if (!skip) {
      for (const ff of getFormFields(form)) ff.validate();
      for (const field of getMatchFields(form)) checkMatch(field, form);
      // After data-match, which clears the custom validity it owns.
      mistyped = getTypedControls(form).map(control => checkValueType(control, form, true)).filter(found => found !== null);
      for (const fs of groupFieldsets(form)) checkFieldset(form, fs);
      markBareControls(form);
    }
    TYPE_BLOCKED.set(form, mistyped);

    // Only a group the coordinator judges counts here: a fieldset that
    // merely carries data-invalid (a server rendered it so) says nothing
    // about this attempt.
    const valid = skip || (form.checkValidity() && !groupFieldsets(form).some(fs => fs.hasAttribute('data-invalid')) && mistyped.length === 0);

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
          // A control in a <form-field> shows its message there. One
          // outside has nowhere to show it and the form has no summary, so
          // the browser shows it, as it does for a form it validates itself.
          const control = /** @type {HTMLInputElement} */ (first);
          if (!owningFormField(first) && typeof control.reportValidity === 'function') control.reportValidity();
        }
      }
      return;
    }

    clearSummary(summary);

    // Read as an attribute: a control named "dataset" would stand in for
    // the property.
    const submitMode = (form.getAttribute('data-submit') ?? 'native').trim().toLowerCase();

    // What the markup alone gets wrong (a method, an encoding, a header
    // name fetch mode cannot send) is settled before vb:beforesubmit, so
    // nothing (a loading button, bot protection) starts for a submission
    // that will not happen.
    if (submitMode === 'fetch' && !closesDialog) {
      const mistake = checkForm(form, submitter);
      if (mistake) {
        refuseToSend(form, mistake);
        return;
      }
      // A form with no method used to be sent as a POST. It is a GET now,
      // as in the browser, with its fields in the address: say so once.
      if (!form.hasAttribute('method') && !submitter?.hasAttribute('formmethod') && !NO_METHOD_SAID.has(form)) {
        NO_METHOD_SAID.add(form);
        console.warn('[form-coordinator] This data-submit="fetch" form has no method, so it is sent as a GET with its fields in the address, as the browser would send it. Write method="post" to post it, or method="get" to say that a GET is meant.', form);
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

    if (closesDialog) {
      submitNatively(form, submitter);
    } else if (submitMode === 'fetch') {
      fetchSubmit(form, submitter);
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
      // While a server's pause lasts the form still cannot be sent, and it
      // goes on saying why: a reset empties the fields, not the wait.
      const waiting = WAITING.get(form);
      if (!(waiting && waiting.until > Date.now())) clearErrorStatus(form);
      // A type message was about the value that has just gone.
      for (const control of getTypedControls(form)) checkValueType(control, form);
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
  /**
   * Enhance one form. A form this cannot handle (a control named after a
   * method of the form, such as "setAttribute", stands in for it) is left
   * to the browser, and does not stop the forms after it.
   * @param {Element} form
   */
  const enhance = (form) => {
    try {
      enhanceForm(/** @type {HTMLFormElement} */ (form));
    } catch (error) {
      console.error('[form-coordinator] This form could not be enhanced, and is left to the browser.', form, error);
    }
  };

  for (const form of document.querySelectorAll(COORDINATED)) enhance(form);

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const el = /** @type {Element} */ (node);
        if (el.matches?.(COORDINATED)) enhance(el);
        el.querySelectorAll?.(COORDINATED).forEach(enhance);
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // A typed value is checked as it changes. One listener on the document
  // covers a control added later and one tied to its form from outside it
  // (form=""), and it runs in the capture phase, so the validity is up to
  // date when a <form-field> looks at it.
  const recheckType = (/** @type {Event} */ e) => {
    const el = /** @type {HTMLInputElement} */ (e.target);
    const form = el?.form;
    if (form && el.hasAttribute('data-value-type') && form.hasAttribute('data-vb-enhanced')) checkValueType(el, form);
  };
  document.addEventListener('input', recheckType, true);
  document.addEventListener('change', recheckType, true);
  // The mark on a control outside <form-field> goes when its value is put
  // right. On the document too, for a control outside its form's subtree.
  document.addEventListener('input', unmarkIfValid);
  document.addEventListener('change', unmarkIfValid);

  // A page restored from the back/forward cache comes back exactly as it
  // was left. For a form that was followed by a redirect, that is still in
  // its sending state: make it usable again.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    for (const form of document.querySelectorAll('form[data-submitting]')) {
      PENDING.get(/** @type {HTMLFormElement} */ (form))?.();
      form.removeAttribute('data-success');
    }
  });
}
