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

/** Validatable controls in tree order (form="" association included). */
function getControls(form) {
  return /** @type {HTMLInputElement[]} */ ([...form.elements])
    .filter(el => /** @type {any} */ (el).willValidate && !('honeypot' in /** @type {HTMLElement} */ (el).dataset));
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
    || field.name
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
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
 * Show the form-level error region, scrolled into view if it is not.
 *
 * @param {HTMLFormElement} form
 * @param {string[]} [messages] - Messages from the server, shown one per
 *   line. With none, the region shows what the author wrote in it, else the
 *   data-message-network text.
 */
function showFormError(form, messages = []) {
  const el = getErrorElement(form);
  if (!AUTHORED_ERROR.has(el)) {
    const authored = !el.hasAttribute('data-vb-generated') && el.textContent.trim() !== '';
    AUTHORED_ERROR.set(el, authored ? [...el.childNodes] : null);
  }
  const authored = AUTHORED_ERROR.get(el);

  if (messages.length) {
    el.textContent = messages.join('\n');
  } else if (authored) {
    el.replaceChildren(...authored);
  } else {
    el.textContent = text(form, null, 'data-message-network');
    el.setAttribute('data-vb-generated', '');
  }
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest' });
}

function showNetworkError(form) {
  form.dataset.error = 'network';
  showFormError(form);
}

function resetStatus(form) {
  if (form.hasAttribute('data-success')) {
    delete form.dataset.success;
    const successEl = /** @type {HTMLElement|null} */ (form.querySelector('[data-form-success]'));
    if (successEl) {
      successEl.hidden = true;
      // An emptied status region announces its text again on the next success.
      if (successEl.hasAttribute('data-vb-generated')) successEl.textContent = '';
    }
  }
  delete form.dataset.error;
  const errorEl = /** @type {HTMLElement|null} */ (form.querySelector('[data-form-error]'));
  if (errorEl) errorEl.hidden = true;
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

async function fetchSubmit(form, submitter) {
  // A method or encoding this mode cannot send is an authoring error, and
  // says so. Sending something else in its place would hide the mistake.
  const plan = requestPlan(form, submitter);
  if ('unsupported' in plan) {
    console.error(`[form-coordinator] data-submit="fetch" cannot send ${plan.unsupported}. Nothing was sent.`, plan.on);
    showNetworkError(form);
    return;
  }
  const { method, type } = plan;

  const button = submitter ?? defaultButton(form);
  const action = submitter?.hasAttribute('formaction')
    ? /** @type {HTMLButtonElement} */ (submitter).formAction
    : form.action;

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

    // The server answered with a redirect, and fetch has already followed
    // it. Take the user to that page, as a native form would; showing the
    // success message here would leave them on a page the server moved
    // them away from. The form is marked accepted and keeps its sending
    // state until the page is left, so nothing can be sent twice while the
    // browser is on its way.
    if (response.redirected) {
      form.dataset.success = '';
      location.assign(response.url);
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
 * Mark a control outside <form-field> with a server's message: custom
 * validity (so the summary lists it and the form will not resubmit as it
 * is) and aria-invalid. Editing any control of that name clears it.
 *
 * @param {HTMLInputElement} control - The control that carries the message
 * @param {Element[]} group - Every control of that name (a radio group has several)
 * @param {string} message
 */
function markServerError(control, group, message) {
  control.setCustomValidity(message);
  control.setAttribute('aria-invalid', 'true');
  MARKED.add(control);

  const clear = () => {
    control.setCustomValidity('');
    if (control.validity.valid) {
      control.removeAttribute('aria-invalid');
      MARKED.delete(control);
    }
    for (const el of group) {
      el.removeEventListener('input', clear);
      el.removeEventListener('change', clear);
    }
  };
  for (const el of group) {
    el.addEventListener('input', clear);
    el.addEventListener('change', clear);
  }
}

/**
 * Put a server's field errors where the user will see them. Each message
 * goes to the first place that fits:
 *
 *  1. the <form-field> that owns a control of that name;
 *  2. a control of that name that can be validated: it is marked invalid,
 *     and its message is listed in the summary, or in the form-level
 *     region when the form has no summary;
 *  3. the form-level region: a hidden or disabled control, or a name no
 *     control has, such as `_form`.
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
  /** @type {string[]} */
  const formLevel = [];
  let any = false;

  for (const [name, value] of Object.entries(errors)) {
    const message = String(value ?? '').trim();
    if (!message) continue;
    any = true;

    const controls = /** @type {any[]} */ ([...form.elements]).filter(el => el.name === name);

    const formField = controls.map(el => owningFormField(el)).find(Boolean);
    if (formField) {
      formField.setError(message);
      // Clear custom validity on next input so resubmission works
      formField.input?.addEventListener('input', () => formField.clearError(), { once: true });
      continue;
    }

    const control = controls.find(el => el.willValidate);
    if (control) {
      markServerError(control, controls, message);
      if (!summary) formLevel.push(`${getLabelText(form, control)}: ${message}`);
      continue;
    }

    formLevel.push(message);
  }

  if (!any) return false;

  form.dataset.error = '';
  if (summary) updateSummary(form, summary, { focus: true });
  else firstInvalidControl(form)?.focus();
  if (formLevel.length) showFormError(form, formLevel);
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
      } else {
        const first = firstInvalidControl(form);
        if (first) {
          first.scrollIntoView({ behavior: 'smooth', block: 'center' });
          first.focus();
        }
      }
      return;
    }

    clearSummary(summary);

    // Bot protection / loading-state hook — fires before submission
    const beforeEvent = new CustomEvent('vb:beforesubmit', {
      bubbles: true,
      cancelable: true,
      detail: { form, submitter },
    });
    form.dispatchEvent(beforeEvent);
    if (beforeEvent.defaultPrevented) return;

    const submitMode = form.dataset.submit ?? 'native';

    if (submitMode === 'fetch') {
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
