/**
 * form-request — Vanilla Breeze
 *
 * A form as a request, and a response as an outcome: the rules of the form
 * submission contract (admin/specs/form-submission-v1.md), as pure
 * functions. The form coordinator calls them; so can any other sender.
 *
 * This file imports nothing, on purpose, so another library can take it as
 * it is. It is exported from the package as `vanilla-breeze/form-request`.
 */

// ── Name paths (contract section 3) ──────────────────────────────────

/** Most segments in a path, the first key included (F-N3). */
const MAX_SEGMENTS = 8;
/** An array index: 0 to 999, with no leading zero (F-N3). */
const INDEX = /^(0|[1-9]\d{0,2})$/;

/**
 * Split a control name into path segments (F-N1).
 *
 * `a[b]` is an object key, `a[0]` an array index, and a trailing `a[]`
 * appends: its last segment is ''. A name that is not a well-formed path,
 * or that is over a limit, gives null, and the caller uses the name whole
 * as one literal key (F-N2, F-N3).
 *
 * @param {string} name
 * @returns {(string | number)[] | null}
 */
export function parsePath(name) {
  const open = name.indexOf('[');
  if (open === -1) return [name];
  if (open === 0) return null; // starts with a bracket

  /** @type {(string | number)[]} */
  const segments = [name.slice(0, open)];
  let rest = name.slice(open);
  while (rest) {
    const match = /^\[([^[\]]*)\]/.exec(rest);
    if (!match) return null; // an unclosed bracket, or text after a closing one
    rest = rest.slice(match[0].length);
    const inner = match[1];
    if (inner === '') {
      if (rest) return null; // [] that is not last
      segments.push('');
    } else if (INDEX.test(inner)) {
      segments.push(Number(inner));
    } else if (/^[1-9]\d*$/.test(inner)) {
      return null; // an index over the limit
    } else {
      segments.push(inner); // a key; digits with a leading zero are one too
    }
  }
  return segments.length > MAX_SEGMENTS ? null : segments;
}

/** Objects and lists made here to hold keys and indices. Anything else is a value. */
const CONTAINERS = new WeakSet();
/** Lists made here from two values for one place. */
const LISTS = new WeakSet();

/**
 * A new container for what the next segment needs: a list for an index or
 * an append, else an object. Objects have no prototype, so `__proto__` and
 * `constructor` are ordinary keys and no prototype can be reached (F-N4).
 * @param {string | number} next
 */
function container(next) {
  const made = typeof next === 'number' || next === '' ? [] : Object.create(null);
  CONTAINERS.add(made);
  return made;
}

/**
 * A second value for a place that has one (F-N5).
 * @param {any} existing
 * @param {unknown} value
 */
function merge(existing, value) {
  if (CONTAINERS.has(existing)) {
    // The place holds a structure: a list takes the value as its next
    // item, an object keeps it under the empty key.
    if (Array.isArray(existing)) existing.push(value);
    else existing[''] = '' in existing ? merge(existing[''], value) : value;
    return existing;
  }
  if (LISTS.has(existing)) {
    existing.push(value);
    return existing;
  }
  const list = [existing, value];
  LISTS.add(list);
  return list;
}

/**
 * Put a value at path[at…] inside a holder. Returns the holder: the same
 * one, or the object that took a list's place when a key came under it.
 *
 * @param {any} holder
 * @param {(string | number)[]} path
 * @param {number} at
 * @param {unknown} value
 */
function place(holder, path, at, value) {
  const segment = path[at];

  // A key under a list turns the list into an object keyed by its indices (F-N5).
  if (Array.isArray(holder) && typeof segment === 'string' && segment !== '') {
    const object = container('key');
    holder.forEach((item, index) => { object[index] = item; });
    holder = object;
  }

  const key = Array.isArray(holder)
    ? (segment === '' ? holder.length : segment)
    : (segment === '' ? String(Object.keys(holder).length) : String(segment));
  const has = key in holder;

  if (at === path.length - 1) {
    holder[key] = has ? merge(holder[key], value) : value;
    return holder;
  }

  const next = path[at + 1];
  let child = holder[key];
  if (!has) {
    child = container(next);
  } else if (!CONTAINERS.has(child)) {
    // A container under a plain value: a list starts with that value, an
    // object keeps it under the empty key (F-N5).
    const plain = child;
    child = container(next);
    if (Array.isArray(child)) child.push(plain);
    else child[''] = plain;
  }
  holder[key] = place(child, path, at + 1, value);
  return holder;
}

/**
 * Build one structure from entries, by the name path rules (F-N1 to F-N5).
 * Every object in it has no prototype.
 *
 * @param {Iterable<[string, unknown]>} entries
 * @returns {Record<string, unknown>}
 */
export function toStructure(entries) {
  const root = container('key');
  for (const [name, value] of entries) place(root, parsePath(name) ?? [name], 0, value);
  return root;
}

// ── Typed values (contract section 4, F-J9 and F-J13) ────────────────

/** A number as code writes it: digits, one full stop, an optional exponent. */
const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
/** Marks that set the direction of text and are not part of a number. */
const DIRECTION_MARKS = /[؜‎‏]/g;
const TRUE_WORDS = new Set(['true', '1', 'on', 'yes']);
const FALSE_WORDS = new Set(['false', '0', 'off', 'no', '']);

/**
 * A number as code writes it, or null when the text is not one.
 * @param {string} text
 * @returns {number | null}
 */
function readNumber(text) {
  const trimmed = text.trim();
  const number = PLAIN_NUMBER.test(trimmed) ? Number(trimmed) : NaN;
  return Number.isFinite(number) ? number : null;
}

/**
 * How a locale writes numbers: its group and decimal separators and its
 * ten digits. `latin` asks for the same locale written with 0 to 9.
 * @type {Map<string, { group: string, decimal: string, digits: string } | null>}
 */
const NUMBER_STYLES = new Map();

/**
 * @param {string} locale
 * @param {boolean} latin
 */
function numberStyle(locale, latin) {
  const key = `${latin ? 'latn' : ''}:${locale}`;
  let style = NUMBER_STYLES.get(key);
  if (style === undefined) {
    try {
      const options = latin ? { numberingSystem: 'latn' } : {};
      const parts = new Intl.NumberFormat(locale, options).formatToParts(1234567.5);
      const part = (/** @type {string} */ type) => parts.find((p) => p.type === type)?.value;
      // 9876543210 written out and reversed: the character at index n is the digit n.
      const digits = [...new Intl.NumberFormat(locale, { ...options, useGrouping: false }).format(9876543210)].reverse().join('');
      style = { group: part('group') ?? ',', decimal: part('decimal') ?? '.', digits };
    } catch {
      style = null; // not a locale Intl knows
    }
    NUMBER_STYLES.set(key, style);
  }
  return style;
}

/**
 * A number as a person writes it in a locale, or null when the text is not
 * one. Group separators are accepted only where that locale puts them: in
 * the whole part, with three digits after the last one. So "1.5" in a
 * German page and "1,5" in an English one are refused, where reading the
 * mark as a group separator would give 15.
 *
 * @param {string} text
 * @param {string} locale
 * @returns {number | null}
 */
function readLocalNumber(text, locale) {
  let rest = text.replace(DIRECTION_MARKS, '').trim();
  let style = numberStyle(locale, false);
  if (style === null) return readNumber(text);
  // Digits typed as 0 to 9 in a locale with digits of its own come with that
  // locale's Latin separators.
  if (style.digits !== '0123456789' && /\d/.test(rest)) style = numberStyle(locale, true) ?? style;
  const { group, decimal, digits } = style;

  let sign = '';
  if (/^[+\-−]/.test(rest)) {
    sign = rest[0] === '+' ? '' : '-';
    rest = rest.slice(1);
  }
  if (digits !== '0123456789') {
    rest = [...rest].map((c) => (digits.includes(c) ? String(digits.indexOf(c)) : c)).join('');
  }

  const [whole, fraction = '', ...more] = rest.split(decimal);
  if (more.length > 0 || !/^\d*$/.test(fraction)) return null;

  // A space of any kind stands for a space, and either apostrophe for the other.
  const separator = /\s/.test(group) ? /\s/ : /['’]/.test(group) ? /['’]/ : group;
  const groups = whole.split(separator);
  const last = groups.length - 1;
  const grouped = groups.every((part, i) => (
    last === 0 ? /^\d*$/.test(part)
      : i === 0 ? /^\d+$/.test(part)
        : i === last ? /^\d{3}$/.test(part)
          : /^\d{2,3}$/.test(part) // two digits, as lakh and crore are written
  ));
  const joined = groups.join('');
  if (!grouped || (joined === '' && fraction === '')) return null;

  const number = Number(`${sign}${joined || '0'}.${fraction || '0'}`);
  return Number.isFinite(number) ? number : null;
}

/**
 * Turn text into the type a control's `data-value-type` names (F-J9).
 *
 * `number` and `integer` give null for empty text. With `locale` they are
 * read as a person writes them there (F-J13); without, as code writes
 * them. An integer must be whole and small enough for a JSON number to
 * hold exactly. `boolean` takes true, 1, on, yes and false, 0, off, no in
 * any case, and empty text is false. `json` takes any JSON text, and empty
 * text is null.
 *
 * @param {string} text
 * @param {'string' | 'number' | 'integer' | 'boolean' | 'json'} type
 * @param {string} [locale] - Read numbers with this locale's separators and digits
 * @returns {{ ok: true, value: unknown } | { ok: false }}
 */
export function coerceValue(text, type, locale) {
  switch (type) {
    case 'string':
      return { ok: true, value: text };
    case 'number':
    case 'integer': {
      if (text.trim() === '') return { ok: true, value: null };
      const number = locale === undefined ? readNumber(text) : readLocalNumber(text, locale);
      if (number === null || (type === 'integer' && !Number.isSafeInteger(number))) return { ok: false };
      return { ok: true, value: number };
    }
    case 'boolean': {
      const word = text.trim().toLowerCase();
      if (TRUE_WORDS.has(word)) return { ok: true, value: true };
      return FALSE_WORDS.has(word) ? { ok: true, value: false } : { ok: false };
    }
    case 'json': {
      if (text.trim() === '') return { ok: true, value: null };
      try {
        return { ok: true, value: JSON.parse(text) };
      } catch {
        return { ok: false };
      }
    }
    default:
      return { ok: false };
  }
}

// ── A form as JSON (contract section 4) ──────────────────────────────

/** The types `data-value-type` may name. */
const VALUE_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'json']);
/** Input types that send a value only as the button that was pressed. */
const BUTTON_TYPES = new Set(['submit', 'reset', 'button', 'image']);
/** Input types whose value has a format of its own, which no person types. */
const FORMATTED_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week', 'color']);

/**
 * The form's controls. They are read with the getter of the prototype,
 * because a control named "elements" takes the place of the form's own
 * property.
 *
 * @param {HTMLFormElement} form
 * @returns {Element[]}
 */
export function listedElements(form) {
  const getter = Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, 'elements')?.get;
  return Array.from(getter ? getter.call(form) : form.elements);
}

/**
 * A control's name: the property when it is a string, else the attribute
 * (a custom element need not have the property).
 *
 * @param {Element} el
 * @returns {string}
 */
export function controlName(el) {
  const name = /** @type {any} */ (el).name;
  return typeof name === 'string' ? name : el.getAttribute('name') ?? '';
}

/**
 * The language a control's text is written in: the nearest `lang`, else
 * the browser's.
 *
 * @param {Element} el
 * @returns {string}
 */
export function localeOf(el) {
  return el.closest('[lang]')?.getAttribute('lang') || navigator.language;
}

/**
 * What a control is, for deciding the shape of its value.
 *  - text: a person types it (numbers follow the locale)
 *  - value: text in a format of its own (hidden, date, time, colour)
 *  - none: listed in the form but never submitted (output, fieldset, object)
 *
 * @param {Element} el
 * @returns {'text' | 'value' | 'number' | 'checkbox' | 'radio' | 'hidden' | 'file' | 'select' | 'select-multiple' | 'custom' | 'button' | 'none'}
 */
function kindOf(el) {
  const tag = el.localName;
  if (tag === 'input') {
    const type = /** @type {HTMLInputElement} */ (el).type;
    if (type === 'checkbox' || type === 'radio' || type === 'hidden' || type === 'file') return type;
    if (type === 'number' || type === 'range') return 'number';
    if (BUTTON_TYPES.has(type)) return 'button';
    return FORMATTED_TYPES.has(type) ? 'value' : 'text';
  }
  if (tag === 'textarea') return 'text';
  if (tag === 'select') return /** @type {HTMLSelectElement} */ (el).multiple ? 'select-multiple' : 'select';
  if (tag === 'button') return 'button';
  return tag.includes('-') ? 'custom' : 'none';
}

/**
 * How a control's value is to be read: the type its `data-value-type`
 * names, and the locale when a person typed the text (F-J13). null when
 * it names no type, or one the contract does not know.
 *
 * @param {Element} el
 * @returns {{ type: Parameters<typeof coerceValue>[1], locale: string | undefined } | null}
 */
function readingOf(el) {
  const type = el.getAttribute('data-value-type') ?? '';
  if (!VALUE_TYPES.has(type)) return null;
  return {
    type: /** @type {Parameters<typeof coerceValue>[1]} */ (type),
    locale: kindOf(el) === 'text' ? localeOf(el) : undefined,
  };
}

/**
 * Does a control's value fit its `data-value-type` (F-J9)? It is read as
 * formToJSON() reads it, so a caller that checks before sending and the
 * JSON that is sent agree. A control that states no type fits, and so
 * does one that would send nothing: a box that is not checked.
 *
 * @param {Element} control
 * @returns {boolean}
 */
export function valueFits(control) {
  const reading = readingOf(control);
  if (reading === null) return true;
  const kind = kindOf(control);
  if ((kind === 'checkbox' || kind === 'radio') && !(/** @type {HTMLInputElement} */ (control).checked)) return true;

  const value = /** @type {any} */ (control).value;
  const texts = kind === 'select-multiple'
    ? [.../** @type {HTMLSelectElement} */ (control).selectedOptions].map((option) => option.value)
    : Array.isArray(value) ? value.map(String) : [value == null ? '' : String(value)];
  return texts.every((text) => coerceValue(text, reading.type, reading.locale).ok);
}

/** No key at all. */
const NO_VALUE = Symbol('no value');

/**
 * The shape the controls of one name give its value (F-J1 to F-J12): no
 * key, one value, or a list. The values are the name's entries in the
 * form data set, so the shape never depends on how many happen to be set
 * where the controls say what it is.
 *
 * @param {(string | number)[] | null} path - The name as a path
 * @param {Element[]} controls - The controls of that name that can submit
 * @param {string[]} texts - The name's text entries
 * @returns {typeof NO_VALUE | { one: string | boolean | null } | { list: string[] }}
 */
function shapeOf(path, controls, texts) {
  const byCount = () => (texts.length > 1 ? { list: texts } : texts.length === 1 ? { one: texts[0] } : NO_VALUE);

  // A name ending [] says it is a list, whatever carries it (F-J5).
  if (path !== null && path[path.length - 1] === '') return { list: texts };
  // A name only the data set has (F-J12).
  if (controls.length === 0) return byCount();

  const kinds = controls.map(kindOf);
  if (kinds.every((kind) => kind === 'checkbox')) {
    if (controls.length > 1) return { list: texts }; // F-J5
    if (controls[0].hasAttribute('value')) return texts.length ? { one: texts[0] } : NO_VALUE; // F-J4
    return { one: texts.length > 0 }; // F-J3
  }
  if (kinds.every((kind) => kind === 'radio')) return { one: texts[0] ?? null }; // F-J6
  if (controls.length === 1) {
    if (kinds[0] === 'select-multiple') return { list: texts }; // F-J7
    if (kinds[0] === 'select') return { one: texts[0] ?? null }; // F-J7
    return byCount(); // F-J1, F-J2, F-J8
  }
  if (controls.length === 2 && kinds.includes('hidden') && kinds.includes('checkbox')) { // F-J11
    if (texts.length === 0) return NO_VALUE;
    return { one: texts.length > 1 ? texts[kinds.indexOf('checkbox')] : texts[0] };
  }
  return { list: texts }; // F-J10
}

/**
 * Is there a value at this path already?
 * @param {any} root
 * @param {(string | number)[]} path
 */
function hasPlace(root, path) {
  let holder = root;
  for (const segment of path) {
    if (!CONTAINERS.has(holder)) return false;
    const held = Array.isArray(holder) ? typeof segment === 'number' && segment in holder : String(segment) in holder;
    if (!held) return false;
    holder = holder[segment];
  }
  return true;
}

/**
 * A form as one JSON value (F-J1 to F-J13).
 *
 * The names give the structure, by the name path rules. The values are
 * the entries of the form data set, so a custom element's value, a
 * `dirname` entry, the pressed button and anything a `formdata` listener
 * changes are all what is sent. The controls decide each value's type and
 * whether it is one value or a list. A file is left out: JSON cannot
 * carry one.
 *
 * `data-value-type` on a control coerces its value. A value that does not
 * fit is kept as text and reported in `failed`, for the caller to treat
 * the control as invalid.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} [submitter] - The button that was pressed
 * @param {FormData} [data] - The form data set, when the caller has built it
 * @param {Element[]} [without] - Controls to leave out: their entries have been taken from `data`
 * @returns {{ value: Record<string, unknown>, failed: { control: Element, type: string }[] }}
 */
export function formToJSON(form, submitter = null, data = new FormData(form, submitter), without = []) {
  /** @type {Map<string, Element[]>} */
  const groups = new Map();
  for (const el of listedElements(form)) {
    const kind = kindOf(el);
    const name = controlName(el);
    if (name === '' || kind === 'button' || kind === 'none' || el.matches(':disabled') || without.includes(el)) continue;
    const group = groups.get(name);
    if (group) group.push(el);
    else groups.set(name, [el]);
  }

  const root = container('key');
  /** @type {{ control: Element, type: string }[]} */
  const failed = [];

  // The controls' names in tree order, then the names only the data set has.
  for (const name of new Set([...groups.keys(), ...data.keys()])) {
    const controls = groups.get(name) ?? [];
    const texts = /** @type {string[]} */ (data.getAll(name).filter((entry) => typeof entry === 'string'));
    const path = parsePath(name);
    const shape = shapeOf(path, controls, texts);
    if (shape === NO_VALUE) continue;

    // The type: what a control of this name states, else a number for
    // number and range inputs. Only text a person typed follows the locale.
    const typed = controls.find((el) => readingOf(el) !== null);
    const reading = typed ? readingOf(typed) : null;
    const type = reading?.type ?? (controls.length > 0 && controls.every((el) => kindOf(el) === 'number') ? 'number' : null);
    const locale = reading?.locale;
    let fits = true;
    const typedValue = (/** @type {string | boolean | null} */ text) => {
      if (type === null || typeof text !== 'string') return text;
      const coerced = coerceValue(text, type, locale);
      if (coerced.ok) return coerced.value;
      fits = false;
      return text;
    };

    if ('one' in shape) {
      place(root, path ?? [name], 0, typedValue(shape.one));
    } else {
      const values = shape.list.map(typedValue);
      const appends = path !== null && path[path.length - 1] === '';
      if (!appends) {
        LISTS.add(values);
        place(root, path ?? [name], 0, values);
      } else if (values.length > 0) {
        for (const value of values) place(root, path, 0, value);
      } else if (!hasPlace(root, path.slice(0, -1))) {
        place(root, path.slice(0, -1), 0, container(''));
      }
    }
    if (!fits && typed) failed.push({ control: typed, type: /** @type {string} */ (type) });
  }

  return { value: root, failed };
}

// ── The request (contract sections 1, 2 and 5) ───────────────────────

/** The methods a form may name (F-M3). */
const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
/** What a `_method` entry on a POST may ask for (F-M2). */
const OVERRIDES = new Set(['put', 'patch', 'delete']);
/** Methods that carry a body. The others carry their entries in the query (F-M6). */
const BODY_METHODS = new Set(['post', 'put', 'patch']);
const URLENCODED = 'application/x-www-form-urlencoded';
const MULTIPART = 'multipart/form-data';
const TEXT = 'text/plain';
const JSON_TYPE = 'application/json';
/** The encodings a form may name (F-E2). */
const ENCODINGS = new Set([URLENCODED, MULTIPART, TEXT, JSON_TYPE]);

/** The `Accept` header for each `data-response` (F-A1). */
const ACCEPT = {
  html: 'text/html, application/problem+json;q=0.9, application/json;q=0.8',
  json: 'application/json, application/problem+json',
  none: 'application/json, application/problem+json',
};

/** A header name as HTTP allows one. */
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
/** What a header's value may hold: no line break, nothing beyond Latin-1. */
const HEADER_VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;
/**
 * Names `data-header` may not use (F-H3): those the browser forbids a
 * script to set, and the two this code sets itself.
 */
const REFUSED_HEADERS = new Set([
  'accept', 'accept-charset', 'accept-encoding', 'access-control-request-headers',
  'access-control-request-method', 'connection', 'content-length', 'content-type', 'cookie',
  'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'referer', 'set-cookie',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'via',
]);

/**
 * An attribute as its author wrote it, trimmed and in lower case. The
 * properties are not used: a control named "method" or "action" takes the
 * place of the form property of that name, and a property maps a value it
 * does not know to a default (F-M7).
 *
 * @param {Element | null} el
 * @param {string} name
 */
function authored(el, name) {
  return el?.getAttribute(name)?.trim().toLowerCase() ?? '';
}

/** @param {Element} el */
function isRefusedHeader(el) {
  const name = (el.getAttribute('data-header') ?? '').trim();
  const lower = name.toLowerCase();
  return !HEADER_NAME.test(name) || REFUSED_HEADERS.has(lower) || lower.startsWith('proxy-') || lower.startsWith('sec-');
}

/**
 * The form's controls that can take part in a submission: listed, not
 * disabled, and not a button (a button takes part only when pressed).
 *
 * @param {HTMLFormElement} form
 */
function liveControls(form) {
  return listedElements(form).filter((el) => {
    const kind = kindOf(el);
    return kind !== 'button' && kind !== 'none' && !el.matches(':disabled');
  });
}

/**
 * What is wrong with a form's markup, if anything (F-M3, F-E2, F-A1, F-H3,
 * F-J9): its method, its encoding, `data-response`, the name in every
 * `data-header`, the type in every `data-value-type`, and the `_method`
 * of its fields and of the pressed button. This is known before anything
 * is collected, so a caller can refuse before it starts.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} [submitter] - The button that was pressed
 * @returns {{ error: string, on: Element } | null} The mistake and the element that carries it
 */
export function checkForm(form, submitter = null) {
  const buttonMethod = authored(submitter, 'formmethod');
  const method = buttonMethod || authored(form, 'method') || 'get';
  if (!METHODS.has(method)) {
    return { error: `method="${method}" is not a method a form can send (get, post, put, patch, delete)`, on: buttonMethod && submitter ? submitter : form };
  }

  if (method !== 'get') {
    const buttonType = authored(submitter, 'formenctype');
    const type = buttonType || authored(form, 'enctype') || URLENCODED;
    if (!ENCODINGS.has(type)) {
      return { error: `enctype="${type}" is not an encoding a form can send (${[...ENCODINGS].join(', ')})`, on: buttonType && submitter ? submitter : form };
    }
  }

  const response = authored(form, 'data-response') || 'html';
  if (!Object.hasOwn(ACCEPT, response)) {
    return { error: `data-response="${response}" is not one of html, json, none`, on: form };
  }

  const controls = liveControls(form);
  for (const el of controls) {
    if (el.hasAttribute('data-header') && isRefusedHeader(el)) {
      return { error: `data-header="${el.getAttribute('data-header')}" is not a header a form can set`, on: el };
    }
    const type = el.getAttribute('data-value-type');
    if (type !== null && !VALUE_TYPES.has(type)) {
      return { error: `data-value-type="${type}" is not one of ${[...VALUE_TYPES].join(', ')}`, on: el };
    }
  }

  // _method counts on a POST only (F-M2); elsewhere it is a field like any other.
  if (method === 'post') {
    const named = submitter && controlName(submitter) === '_method' ? [submitter] : controls.filter((el) => controlName(el) === '_method');
    for (const el of named) {
      const value = String(/** @type {any} */ (el).value ?? el.getAttribute('value') ?? '').trim().toLowerCase();
      if (!OVERRIDES.has(value)) return { error: `_method="${value}" is not one of put, patch, delete`, on: el };
    }
  }
  return null;
}

/**
 * @typedef {object} RequestPlan
 * @property {string} method - In upper case
 * @property {string} url - Absolute
 * @property {Record<string, string>} headers - Promoted names as the author wrote them
 * @property {FormData | URLSearchParams | string | null} body
 * @property {string} enctype - '' when there is no body
 * @property {'html' | 'json' | 'none'} response - From data-response
 * @property {boolean} sameOrigin - Does the request go to the page's own origin?
 * @property {boolean} hasFiles - Is a file selected?
 * @property {string[]} warnings - For the console: what the author may not have meant
 */

/**
 * A form as the request it asks for (F-M1 to F-M7, F-E1 to F-E4, F-H1 to
 * F-H4, F-A1, F-A2). The form data set is built once, here.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} [submitter] - The button that was pressed
 * @returns {RequestPlan | { error: string, on: Element }}
 */
export function planRequest(form, submitter = null) {
  const mistake = checkForm(form, submitter);
  if (mistake) return mistake;

  /** @type {string[]} */
  const warnings = [];
  /** @type {FormData} */
  let data;
  try {
    data = new FormData(form, submitter);
  } catch {
    data = new FormData(form); // the element given is not one of the form's submit buttons
  }

  // ── Method (F-M1 to F-M5) ──
  let method = authored(submitter, 'formmethod') || authored(form, 'method') || 'get';
  if (method === 'post' && data.has('_method')) {
    // The pressed button's value when it names _method, else the last entry,
    // which is the one a server reading the native post would take.
    const entries = data.getAll('_method');
    const fromButton = submitter !== null && controlName(submitter) === '_method';
    const asked = fromButton ? /** @type {any} */ (submitter).value : entries[entries.length - 1];
    const override = typeof asked === 'string' ? asked.trim().toLowerCase() : '';
    if (!OVERRIDES.has(override)) {
      return { error: `_method="${override}" is not one of put, patch, delete`, on: fromButton && submitter ? submitter : form };
    }
    if (fromButton && entries.length > 1) {
      warnings.push('A field and the pressed button both name _method. The button\'s value is used; a form should declare its method one way.');
    }
    method = override;
    data.delete('_method');
  }

  // ── Address (F-M7) ──
  const action = (submitter?.hasAttribute('formaction') ? submitter.getAttribute('formaction') : form.getAttribute('action'))?.trim() ?? '';
  /** @type {URL} */
  let url;
  try {
    // No action is the page itself, whatever <base> says.
    url = action === '' ? new URL(document.URL) : new URL(action, document.baseURI);
  } catch {
    return { error: `action="${action}" is not an address`, on: submitter?.hasAttribute('formaction') ? submitter : form };
  }
  const sameOrigin = url.origin === location.origin;

  // ── Headers (F-H1 to F-H4, F-A1, F-A2) ──
  const response = /** @type {'html' | 'json' | 'none'} */ (authored(form, 'data-response') || 'html');
  /** @type {Record<string, string>} */
  const headers = { accept: ACCEPT[response] };
  if (response === 'none' && sameOrigin) headers.prefer = 'return=minimal';

  // To another origin a promoted value stays where it was, in the body (F-H2).
  /** @type {Element[]} */
  const promoted = [];
  if (sameOrigin) {
    const controls = liveControls(form);
    for (const el of controls) {
      if (!el.hasAttribute('data-header')) continue;
      const name = controlName(el);
      /** @type {FormDataEntryValue | null} */
      let value = null;
      if (name === '') {
        // A header and nothing else (F-H4). A box that is not checked says nothing.
        const kind = kindOf(el);
        const unchecked = (kind === 'checkbox' || kind === 'radio') && !(/** @type {HTMLInputElement} */ (el).checked);
        if (!unchecked) value = String(/** @type {any} */ (el).value ?? '');
      } else {
        // Its entry leaves the data set and becomes the header's value, so
        // what a formdata listener set is what is sent. When another
        // control shares the name, the entry is told apart by its value.
        const entries = data.getAll(name);
        const alone = controls.filter((other) => controlName(other) === name).length === 1;
        const own = String(/** @type {any} */ (el).value ?? '');
        const at = alone ? (entries.length > 0 ? 0 : -1) : entries.indexOf(own);
        if (at !== -1) {
          [value] = entries.splice(at, 1);
          data.delete(name);
          for (const entry of entries) data.append(name, entry);
          promoted.push(el);
        }
      }
      if (value === null) continue;
      if (typeof value !== 'string') value = value.name;
      if (!HEADER_VALUE.test(value)) {
        return { error: `The value of data-header="${el.getAttribute('data-header')}" cannot be sent as a header`, on: el };
      }
      headers[/** @type {string} */ (el.getAttribute('data-header')).trim()] = value;
    }
  }

  // ── Body (F-M6, F-E1 to F-E4) ──
  const isFile = (/** @type {FormDataEntryValue} */ entry) => typeof entry !== 'string' && (entry.name !== '' || entry.size > 0);
  const hasFiles = [...data.values()].some(isFile);
  /** Entries as text: a file gives its name, as the browser sends it (F-E4). */
  const pairs = () => [...data].map(([name, entry]) => [name, typeof entry === 'string' ? entry : entry.name]);
  const namesOnly = 'A file is selected, but only its name is sent: the form needs enctype="multipart/form-data" to send the file.';

  /** @type {FormData | URLSearchParams | string | null} */
  let body = null;
  let enctype = '';
  if (!BODY_METHODS.has(method)) {
    // The entries take the place of the address's own query, as in a native GET.
    url.search = new URLSearchParams(pairs()).toString();
    if (hasFiles) warnings.push(namesOnly);
  } else {
    enctype = authored(submitter, 'formenctype') || authored(form, 'enctype') || URLENCODED;
    // JSON cannot carry a file, so a JSON form with one goes as multipart (F-E3).
    if (enctype === JSON_TYPE && hasFiles) enctype = MULTIPART;
    if (enctype === MULTIPART) {
      body = data;
    } else if (enctype === JSON_TYPE) {
      body = JSON.stringify(formToJSON(form, submitter, data, promoted).value);
      headers['content-type'] = JSON_TYPE;
    } else {
      if (hasFiles) warnings.push(namesOnly);
      body = enctype === TEXT
        ? pairs().map(([name, value]) => `${name}=${value}\r\n`).join('')
        : new URLSearchParams(pairs());
    }
  }

  return { method: method.toUpperCase(), url: url.href, headers, body, enctype, response, sameOrigin, hasFiles, warnings };
}

/**
 * The `Request` a plan describes. The browser's defaults do the rest:
 * cookies go to the page's own origin only, and a redirect is followed.
 *
 * @param {RequestPlan} plan
 * @param {RequestInit} [init] - More for the Request: a signal, for one
 * @returns {Request}
 */
export function toRequest(plan, init = {}) {
  return new Request(plan.url, { method: plan.method, headers: plan.headers, body: plan.body, ...init });
}
