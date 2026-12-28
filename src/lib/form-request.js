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
  const wantsList = typeof next === 'number' || next === '';
  let child = holder[key];
  if (!has) {
    child = container(next);
  } else if (LISTS.has(child) && wantsList) {
    // Two values made a list of this place already: it is the list the
    // name now appends to, whichever came first (F-N5).
    CONTAINERS.add(child);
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
 * Put one entry into a structure. A name that is not a path (parsePath
 * gave null, or the name is empty) is one key of the root, as it stands
 * (F-N2, F-N3).
 *
 * @param {any} root
 * @param {string} name
 * @param {(string | number)[] | null} path - parsePath(name), or null for a literal key
 * @param {unknown} value
 */
function put(root, name, path, value) {
  if (path === null) root[name] = name in root ? merge(root[name], value) : value;
  else place(root, path, 0, value);
}

/**
 * A name as the path to put its value at, or null when the name is one
 * literal key.
 * @param {string} name
 */
function pathOf(name) {
  return name === '' ? null : parsePath(name);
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
  for (const [name, value] of entries) put(root, name, pathOf(name), value);
  return root;
}

// ── Typed values (contract section 4, F-J9 and F-J13) ────────────────

/** A number as code writes it: digits, one full stop, an optional exponent. */
const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
/** Marks that set the direction of text and are not part of a number: ALM, LRM, RLM. */
const DIRECTION_MARKS = /[\u{61c}\u{200e}\u{200f}]/gu;
/** A decimal digit of any script. */
const ANY_DIGIT = /\p{Nd}/gu;
/** A sign before a number: plus, hyphen-minus, or the minus sign (U+2212). */
const SIGN = /^[+\-\u{2212}]/u;
/**
 * Marks that only ever group digits: a space of any kind, an apostrophe
 * (straight or U+2019), the Arabic thousands separator (U+066C). The two
 * that follow add the full stop or the comma, for a number that groups
 * with one of them.
 */
const GROUP_MARKS = /[\s'\u{2019}\u{66c}]/u;
const GROUP_MARKS_AND_STOP = /[\s'\u{2019}\u{66c}.]/u;
const GROUP_MARKS_AND_COMMA = /[\s'\u{2019}\u{66c},]/u;
const TRUE_WORDS = new Set(['true', '1', 'on', 'yes']);
const FALSE_WORDS = new Set(['false', '0', 'off', 'no', '']);

/**
 * A number as code writes it, or null when the text is not one. A whole
 * number must be one a JSON number holds exactly.
 * @param {string} text
 * @returns {number | null}
 */
function readNumber(text) {
  const trimmed = text.trim();
  const number = PLAIN_NUMBER.test(trimmed) ? Number(trimmed) : NaN;
  if (!Number.isFinite(number)) return null;
  return /^[+-]?\d+$/.test(trimmed) && !Number.isSafeInteger(number) ? null : number;
}

/**
 * Text with the decimal digits of any script as 0 to 9. Every script's
 * digits are ten in a row from its zero, so a digit's place in its run is
 * its value.
 * @param {string} text
 */
function asciiDigits(text) {
  return text.replace(ANY_DIGIT, (digit) => {
    const code = /** @type {number} */ (digit.codePointAt(0));
    if (code <= 0x39) return digit;
    let start = code;
    while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start -= 1;
    return String((code - start) % 10);
  });
}

/**
 * How a locale writes numbers: its group and decimal separators, in its
 * own numbering system and, when that differs, with Latin digits. null
 * for a locale Intl does not know.
 * @type {Map<string, { group: string, decimal: string }[] | null>}
 */
const NUMBER_STYLES = new Map();

/** @param {string} locale */
function numberStyles(locale) {
  let styles = NUMBER_STYLES.get(locale);
  if (styles === undefined) {
    styles = [];
    try {
      for (const options of [{}, { numberingSystem: 'latn' }]) {
        const parts = new Intl.NumberFormat(locale, options).formatToParts(1234567.5);
        const part = (/** @type {string} */ type) => parts.find((p) => p.type === type)?.value;
        const style = { group: part('group') ?? ',', decimal: part('decimal') ?? '.' };
        if (!styles.some((known) => known.group === style.group && known.decimal === style.decimal)) styles.push(style);
      }
    } catch {
      styles = null;
    }
    NUMBER_STYLES.set(locale, styles);
  }
  return styles;
}

/**
 * The number that groups of digits and a fraction make, or null when the
 * groups are not groups: the first has one to three digits and no leading
 * zero, and every later one has three (or two before the last, as lakh
 * and crore are written). So "0.500" is never five hundred.
 *
 * @param {string[]} groups - The whole part, split at its group marks
 * @param {string} fraction
 * @param {boolean} twoDigitGroups
 * @returns {number | null}
 */
function fromGroups(groups, fraction, twoDigitGroups) {
  const last = groups.length - 1;
  const valid = last === 0
    ? /^\d*$/.test(groups[0])
    : groups.every((part, i) => (
      i === 0 ? /^[1-9]\d{0,2}$/.test(part)
        : i === last ? /^\d{3}$/.test(part)
          : (twoDigitGroups ? /^\d{2,3}$/ : /^\d{3}$/).test(part)
    ));
  const whole = groups.join('');
  if (!valid || (whole === '' && fraction === '')) return null;
  const number = Number(`${whole || '0'}.${fraction || '0'}`);
  // A whole number must be one a JSON number holds exactly.
  return Number.isFinite(number) && (fraction !== '' || Number.isSafeInteger(number)) ? number : null;
}

/**
 * A number in one locale's own format, or null.
 * @param {string} text - Digits as 0 to 9, no sign
 * @param {string} group
 * @param {string} decimal
 */
function readAs(text, group, decimal) {
  const [whole, fraction = '', ...more] = text.split(decimal);
  if (more.length > 0 || !/^\d*$/.test(fraction)) return null;
  // A space of any kind stands for a space, and either apostrophe for the other.
  const separator = /\s/.test(group) ? /\s/ : /['\u{2019}]/u.test(group) ? /['\u{2019}]/u : group;
  return fromGroups(whole.split(separator), fraction, true);
}

/**
 * A number written another common way, when it can mean only one thing:
 * with either a full stop or a comma for the decimal ("3.5" in a German
 * page, "3,5" in an English one: a phone's decimal key follows the device,
 * not the page), with both marks, where the last is the decimal
 * ("1.234,56"), or with one mark more than once, which can only be
 * grouping ("1.234.567"). One mark alone with three digits after it could
 * be a decimal or a group of thousands, and is refused unless only a zero
 * stands before it.
 *
 * @param {string} rest - Digits as 0 to 9, no sign
 * @returns {number | null}
 */
function readOtherWay(rest) {
  // The full-width full stop and the Arabic decimal mark; the full-width comma.
  const text = rest.replace(/[\u{ff0e}\u{66b}]/gu, '.').replace(/\u{ff0c}/gu, ',');
  const stops = text.split('.').length - 1;
  const commas = text.split(',').length - 1;
  /** @type {string | null} */
  let decimal = null;
  let grouping = GROUP_MARKS;
  if (stops > 0 && commas > 0) {
    decimal = text.lastIndexOf('.') > text.lastIndexOf(',') ? '.' : ',';
    if ((decimal === '.' ? stops : commas) !== 1) return null;
    grouping = decimal === '.' ? GROUP_MARKS_AND_COMMA : GROUP_MARKS_AND_STOP;
  } else if (stops + commas === 1) {
    decimal = stops ? '.' : ',';
  } else if (stops + commas > 1) {
    grouping = stops ? GROUP_MARKS_AND_STOP : GROUP_MARKS_AND_COMMA;
  }

  const [wholeText, fraction = ''] = decimal === null ? [text] : text.split(decimal);
  if (!/^\d*$/.test(fraction)) return null;
  const groups = wholeText.split(grouping);
  if (decimal !== null && groups.length === 1 && fraction.length === 3 && !/^0*$/.test(groups[0])) return null;
  return fromGroups(groups, fraction, false);
}

/**
 * A number as a person writes it, or null when the text is not one or
 * could mean two things. It is read first as the locale writes numbers:
 * "1.234" is 1234 in German and "1,234" is 1234 in English. A group
 * separator counts only where that locale puts one. Failing that, it is
 * read as readOtherWay() describes.
 *
 * @param {string} text
 * @param {string} locale
 * @returns {number | null}
 */
function readLocalNumber(text, locale) {
  let rest = asciiDigits(text.replace(DIRECTION_MARKS, '').trim());
  let negative = false;
  if (SIGN.test(rest)) {
    negative = rest[0] !== '+';
    rest = rest.slice(1);
  }

  /** @type {number | null} */
  let number = null;
  for (const style of numberStyles(locale) ?? []) {
    number = readAs(rest, style.group, style.decimal);
    if (number !== null) break;
  }
  number ??= readOtherWay(rest);
  if (number === null) return null;
  return negative ? -number : number;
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
  const type = authored(el, 'data-value-type');
  if (!VALUE_TYPES.has(type)) return null;
  // Text a person typed follows the locale. A field nobody can type in
  // holds what code wrote, like a hidden one.
  const typedByAPerson = kindOf(el) === 'text' && !(/** @type {HTMLInputElement} */ (el).readOnly);
  return {
    type: /** @type {Parameters<typeof coerceValue>[1]} */ (type),
    locale: typedByAPerson ? localeOf(el) : undefined,
  };
}

/**
 * Does a control's value fit its `data-value-type` (F-J9)? It is read as
 * formToJSON() reads it, so a caller that checks before sending and the
 * JSON that is sent agree. A control that states no type fits, and so
 * does one that would send nothing: a control with no name, a box that is
 * not checked.
 *
 * @param {Element} control
 * @returns {boolean}
 */
export function valueFits(control) {
  const reading = readingOf(control);
  if (reading === null || controlName(control) === '') return true;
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
 * The controls are all of the name's, disabled ones too: a group keeps
 * its shape when one of its members is switched off.
 *
 * @param {(string | number)[] | null} path - The name as a path
 * @param {Element[]} controls - The controls of that name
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
    // A custom element that says it takes several values, as a select does (F-J8).
    if (kinds[0] === 'custom' && controls[0].hasAttribute('multiple')) return { list: texts };
    return byCount(); // F-J1, F-J2, F-J8
  }
  // A hidden input beside one checkbox or a radio group: the value sent
  // when nothing is checked. The checked value wins (F-J11).
  const others = kinds.filter((kind) => kind !== 'hidden');
  const fallback = others.length === kinds.length - 1
    && ((others.length === 1 && others[0] === 'checkbox') || others.every((kind) => kind === 'radio'));
  if (fallback) {
    if (texts.length === 0) return NO_VALUE;
    return { one: texts.length > 1 ? texts[kinds.indexOf('hidden') === 0 ? 1 : 0] : texts[0] };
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
  // Every control of a name decides its shape, so a group stays a group
  // when a member is disabled. A name whose controls are all disabled
  // takes no part, as in a form post.
  /** @type {Map<string, { controls: Element[], live: boolean }>} */
  const groups = new Map();
  for (const el of listedElements(form)) {
    const kind = kindOf(el);
    const name = controlName(el);
    if (name === '' || kind === 'button' || kind === 'none' || without.includes(el)) continue;
    const group = groups.get(name) ?? { controls: [], live: false };
    group.controls.push(el);
    group.live ||= !el.matches(':disabled');
    groups.set(name, group);
  }

  const root = container('key');
  /** @type {{ control: Element, type: string }[]} */
  const failed = [];

  // The controls' names in tree order, then the names only the data set has.
  for (const name of new Set([...groups.keys(), ...data.keys()])) {
    const group = groups.get(name);
    const controls = group?.controls ?? [];
    const texts = /** @type {string[]} */ (data.getAll(name).filter((entry) => typeof entry === 'string'));
    if (group && !group.live && texts.length === 0) continue;
    const path = pathOf(name);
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
      put(root, name, path, typedValue(shape.one));
    } else {
      const values = shape.list.map(typedValue);
      const appends = path !== null && path[path.length - 1] === '';
      if (!appends) {
        LISTS.add(values);
        put(root, name, path, values);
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
  'access-control-request-method', 'access-control-request-private-network',
  'connection', 'content-length', 'content-type', 'cookie',
  'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'referer', 'set-cookie',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'via',
]);

/**
 * One of this library's own attributes (data-response, data-value-type)
 * as its author wrote it, trimmed and in lower case.
 *
 * @param {Element | null} el
 * @param {string} name
 */
function authored(el, name) {
  return el?.getAttribute(name)?.trim().toLowerCase() ?? '';
}

/**
 * The method a submission names, as the browser reads it: the pressed
 * button's `formmethod` when it has that attribute, else the form's
 * `method`, else "get". It is compared without regard to case and, as in
 * the browser, with nothing trimmed, so " post " is not a method. An
 * empty attribute is the default. The value is not judged here.
 *
 * The attributes are read, not the properties: a control named "method"
 * takes the place of the form property of that name, and a property maps
 * a value it does not know to a default (F-M7).
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} [submitter] - The button that was pressed
 * @returns {string} In lower case: "get", "post", "dialog", or whatever was written
 */
export function submitMethod(form, submitter = null) {
  const written = submitter?.getAttribute('formmethod') ?? form.getAttribute('method') ?? '';
  return written === '' ? 'get' : written.toLowerCase();
}

/**
 * The encoding a submission names, read the same way: `formenctype` on
 * the pressed button, else `enctype`, else urlencoded.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} submitter
 */
function submitEnctype(form, submitter) {
  const written = submitter?.getAttribute('formenctype') ?? form.getAttribute('enctype') ?? '';
  return written === '' ? URLENCODED : written.toLowerCase();
}

/** @param {Element} el */
function isRefusedHeader(el) {
  const name = (el.getAttribute('data-header') ?? '').trim();
  const lower = name.toLowerCase();
  return !HEADER_NAME.test(name) || REFUSED_HEADERS.has(lower) || lower.startsWith('proxy-') || lower.startsWith('sec-');
}

/**
 * A line break as a form post carries it: CR LF, whatever the control
 * holds (F-E4). The browser does the same when it sends a form.
 * @param {string} text
 */
function crlf(text) {
  return text.replace(/\r\n|\r|\n/g, '\r\n');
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
  const method = submitMethod(form, submitter);
  // method="dialog" is the browser's: it closes the dialog and sends
  // nothing, so there is nothing here to get wrong.
  if (method === 'dialog') return null;
  if (!METHODS.has(method)) {
    return { error: `method="${method}" is not a method a form can send (get, post, put, patch, delete)`, on: submitter?.hasAttribute('formmethod') ? submitter : form };
  }

  if (method !== 'get') {
    const type = submitEnctype(form, submitter);
    if (!ENCODINGS.has(type)) {
      return { error: `enctype="${type}" is not an encoding a form can send (${[...ENCODINGS].join(', ')})`, on: submitter?.hasAttribute('formenctype') ? submitter : form };
    }
  }

  const response = authored(form, 'data-response') || 'html';
  if (!Object.hasOwn(ACCEPT, response)) {
    return { error: `data-response="${response}" is not one of html, json, none`, on: form };
  }

  const controls = liveControls(form);
  // The pressed button can carry a header too.
  for (const el of submitter?.hasAttribute('data-header') ? [...controls, submitter] : controls) {
    if (el.hasAttribute('data-header') && isRefusedHeader(el)) {
      return { error: `data-header="${el.getAttribute('data-header')}" is not a header a form can set`, on: el };
    }
    if (el.hasAttribute('data-value-type') && !VALUE_TYPES.has(authored(el, 'data-value-type'))) {
      return { error: `data-value-type="${el.getAttribute('data-value-type')}" is not one of ${[...VALUE_TYPES].join(', ')}`, on: el };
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
 * The controls whose `data-header` makes a request header (F-H1, F-H4):
 * the form's controls that take part in a submission, and the pressed
 * button, when they carry the attribute. A box that is not checked says
 * nothing, as a header or otherwise, and neither does a disabled control.
 *
 * @param {HTMLFormElement} form
 * @param {HTMLElement | null} [submitter] - The button that was pressed
 * @returns {Element[]}
 */
export function headerControls(form, submitter = null) {
  const controls = liveControls(form);
  return (submitter?.hasAttribute('data-header') ? [...controls, submitter] : controls).filter((el) => {
    if (!el.hasAttribute('data-header')) return false;
    const kind = kindOf(el);
    return !((kind === 'checkbox' || kind === 'radio') && !(/** @type {HTMLInputElement} */ (el).checked));
  });
}

/**
 * Take one control's entry out of a form data set, and return it: null
 * when the control has no entry there. Where the name is shared (another
 * control, the pressed button), the entry is told apart by its value.
 *
 * This is how a control with `data-header` leaves the body (F-H1). It is
 * for the controls headerControls() returns: a disabled control or an
 * unchecked box has no entry of its own, and would take another's.
 *
 * @param {FormData} data - Changed in place
 * @param {HTMLFormElement} form
 * @param {Element} el - A named control of the form, or its pressed button
 * @param {HTMLElement | null} [submitter] - The button that was pressed
 * @returns {FormDataEntryValue | null}
 */
export function takeEntry(data, form, el, submitter = null) {
  const name = controlName(el);
  const kind = kindOf(el);
  const own = String(/** @type {any} */ (el).value ?? '');
  const entries = data.getAll(name);
  const sharers = liveControls(form).filter((other) => controlName(other) === name).length
    + (submitter && submitter !== el && controlName(submitter) === name ? 1 : 0);
  const alone = sharers === 1 && el !== submitter && kind !== 'checkbox' && kind !== 'radio';
  const at = alone ? (entries.length > 0 ? 0 : -1) : entries.indexOf(own);
  if (at === -1) return null;
  const [value] = entries.splice(at, 1);
  data.delete(name);
  for (const entry of entries) data.append(name, entry);
  return value;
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

  let method = submitMethod(form, submitter);
  if (method === 'dialog') {
    return { error: 'method="dialog" closes a dialog and sends nothing, so there is no request to plan', on: submitter?.hasAttribute('formmethod') ? submitter : form };
  }

  /** @type {string[]} */
  const warnings = [];
  /** @type {FormData} */
  let data;
  try {
    data = new FormData(form, submitter);
  } catch {
    data = new FormData(form); // the element given is not one of the form's submit buttons
  }
  // A browser that cannot take the pressed button as FormData's second
  // argument leaves its entry out. Put it in, so the button's name and
  // value reach the server there too.
  const pressed = /** @type {HTMLButtonElement | null} */ (submitter);
  if (pressed && pressed.type === 'submit' && pressed.form === form && controlName(pressed) !== '' && !data.has(controlName(pressed))) {
    data.append(controlName(pressed), pressed.value);
  }
  /** Controls whose entries have been taken from the data set: they are no part of a JSON body either. */
  /** @type {Element[]} */
  const taken = [];

  // ── Method (F-M1 to F-M5) ──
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
    taken.push(...listedElements(form).filter((el) => controlName(el) === '_method'));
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
  const sameOrigin = isSameOrigin(url.href, location.origin);

  // ── Headers (F-H1 to F-H4, F-A1, F-A2) ──
  const response = /** @type {'html' | 'json' | 'none'} */ (authored(form, 'data-response') || 'html');
  // No prototype: a header may be named like an object property.
  /** @type {Record<string, string>} */
  const headers = Object.create(null);
  headers.accept = ACCEPT[response];
  if (response === 'none' && sameOrigin) headers.prefer = 'return=minimal';

  // To another origin a promoted value stays where it was, in the body (F-H2).
  if (sameOrigin) {
    /** The key each promoted header has in `headers`, by its name in lower case. */
    const written = new Map();
    for (const el of headerControls(form, submitter)) {
      const name = controlName(el);
      const own = String(/** @type {any} */ (el).value ?? '');
      /** @type {FormDataEntryValue | null} */
      let value = null;
      if (name === '') {
        value = own; // a header and nothing else (F-H4)
      } else {
        // Its entry leaves the data set and becomes the header's value, so
        // what a formdata listener set is what is sent.
        value = takeEntry(data, form, el, submitter);
        if (value !== null) taken.push(el);
      }
      if (value === null) continue;
      if (typeof value !== 'string') value = value.name;

      const header = /** @type {string} */ (el.getAttribute('data-header')).trim();
      // The browser drops some headers without saying so (more than the
      // names checkForm knows, and some only for some values). Ask it.
      let sendable = HEADER_VALUE.test(value);
      try {
        sendable &&= new Request(url.href, { method: 'POST', headers: [[header, value]] }).headers.has(header);
      } catch {
        sendable = false;
      }
      if (!sendable) {
        return { error: `data-header="${header}" with this value is not a header the browser will send`, on: el };
      }
      // Two controls for one header: both values, as HTTP joins them.
      const key = written.get(header.toLowerCase()) ?? header;
      headers[key] = key in headers ? `${headers[key]}, ${value}` : value;
      written.set(header.toLowerCase(), key);
    }
  }

  // ── Body (F-M6, F-E1 to F-E4) ──
  const isFile = (/** @type {FormDataEntryValue} */ entry) => typeof entry !== 'string' && (entry.name !== '' || entry.size > 0);
  const hasFiles = [...data.values()].some(isFile);
  /** Entries as text: a file gives its name and a line break is CR LF, as the browser sends them (F-E4). */
  const pairs = () => [...data].map(([name, entry]) => [crlf(name), crlf(typeof entry === 'string' ? entry : entry.name)]);
  const namesOnly = 'A file is selected, but only its name is sent: the form needs enctype="multipart/form-data" to send the file.';

  /** @type {FormData | URLSearchParams | string | null} */
  let body = null;
  let enctype = '';
  if (!BODY_METHODS.has(method)) {
    // The entries take the place of the address's own query, as in a native GET.
    url.search = new URLSearchParams(pairs()).toString();
    if (hasFiles) warnings.push(namesOnly);
  } else {
    enctype = submitEnctype(form, submitter);
    // JSON cannot carry a file, so a JSON form with one goes as multipart (F-E3).
    if (enctype === JSON_TYPE && hasFiles) enctype = MULTIPART;
    if (enctype === MULTIPART) {
      body = data; // fetch writes the content type, with its boundary
    } else if (enctype === JSON_TYPE) {
      const { value, failed } = formToJSON(form, submitter, data, taken);
      if (failed.length > 0) {
        warnings.push(`A value does not fit its data-value-type and is sent as text: ${failed.map((found) => controlName(found.control)).join(', ')}.`);
      }
      body = JSON.stringify(value);
      headers['content-type'] = JSON_TYPE;
    } else {
      if (hasFiles) warnings.push(namesOnly);
      body = enctype === TEXT
        ? pairs().map(([name, value]) => `${name}=${value}\r\n`).join('')
        : new URLSearchParams(pairs());
      // The bare type, as the browser sends it: fetch would add a charset.
      headers['content-type'] = enctype;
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

// ── Reading a response (contract sections 7 and 8) ───────────────────

/** Statuses that say the data was refused, when the body is JSON (F-O5). */
const INVALID_STATUSES = new Set([400, 409, 412, 422, 428]);

/**
 * Is this content type an HTML page?
 * @param {string | null} contentType
 * @returns {boolean}
 */
export function isHtmlType(contentType) {
  return /^\s*(text\/html|application\/xhtml\+xml)\s*(;|$)/i.test(contentType ?? '');
}

/**
 * Is this content type XHTML? It is an HTML page (isHtmlType says so too),
 * and it is XML: it has to be parsed as XML, where `<textarea/>` is a whole
 * element and not the start of one.
 * @param {string | null} contentType
 * @returns {boolean}
 */
export function isXhtmlType(contentType) {
  return /^\s*application\/xhtml\+xml\s*(;|$)/i.test(contentType ?? '');
}

/**
 * Is this content type JSON: `application/json`, or any type whose name
 * ends in `+json`, such as `application/problem+json`?
 * @param {string | null} contentType
 * @returns {boolean}
 */
export function isJsonType(contentType) {
  return /^\s*application\/([\w.!#$&^-]+\+)?json\s*(;|$)/i.test(contentType ?? '');
}

/**
 * Does this address belong to this origin (F-O10)? An opaque origin, which
 * is written "null" (a `data:` address, a sandboxed page), is nobody's:
 * two of them are not one origin.
 *
 * @param {string} url - An absolute address ('' when there is none)
 * @param {string} origin - The page's own origin, as `location.origin` gives it
 * @returns {boolean}
 */
export function isSameOrigin(url, origin) {
  try {
    const theirs = new URL(url).origin;
    return theirs !== 'null' && theirs === origin;
  } catch {
    return false;
  }
}

/**
 * The name of the encoding a decoder knows, or null.
 * @param {string | undefined} label
 * @returns {string | null}
 */
function knownEncoding(label) {
  if (!label) return null;
  try {
    return new TextDecoder(label.trim()).encoding;
  } catch {
    return null;
  }
}

/**
 * A response body as text, in the encoding the browser would read the page
 * in: a byte order mark says first, then the `charset` of the content
 * type, then, for a page, the `<meta>` in its first 1024 bytes. Failing
 * all of those it is UTF-8. JSON is UTF-8 whatever its label says.
 *
 * `response.text()` reads everything as UTF-8, which turns a page in
 * another encoding into question marks.
 *
 * @param {Uint8Array} bytes
 * @param {string | null} contentType
 * @returns {string}
 */
export function decodeBody(bytes, contentType) {
  let encoding = 'utf-8';
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    encoding = 'utf-8';
  } else if (bytes[0] === 0xFE && bytes[1] === 0xFF) {
    encoding = 'utf-16be';
  } else if (bytes[0] === 0xFF && bytes[1] === 0xFE) {
    encoding = 'utf-16le';
  } else if (!isJsonType(contentType)) {
    const named = knownEncoding(/;\s*charset\s*=\s*"?([^";\s]+)/i.exec(contentType ?? '')?.[1]);
    if (named) {
      encoding = named;
    } else if (isHtmlType(contentType)) {
      // Each byte as one character, to look for the declaration.
      const head = new TextDecoder('iso-8859-1').decode(bytes.subarray(0, 1024));
      const declared = knownEncoding(/<meta\b[^>]*\bcharset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head)?.[1]);
      // A page cannot say in single bytes that it is written in pairs of them.
      if (declared && !declared.startsWith('utf-16')) encoding = declared;
    }
  }
  return new TextDecoder(encoding).decode(bytes);
}

/**
 * What a response means for the form (F-O1 to F-O10): the first row of
 * the contract's table that fits.
 *
 * @param {object} facts
 * @param {number} facts.status
 * @param {boolean} facts.redirected - Did fetch follow a redirect to get here?
 * @param {boolean} facts.html - Is the body an HTML page?
 * @param {boolean} facts.json - Is the body JSON?
 * @param {string | null} facts.location - The Location header
 * @param {string | null} facts.retryAfter - The Retry-After header
 * @param {'html' | 'json' | 'none'} facts.mode - The form's data-response
 * @param {boolean} facts.sameOrigin - Did the final response come from the page's own origin?
 * @param {boolean} facts.containsForm - Does the HTML hold an element with the form's id?
 * @param {boolean} [facts.empty] - Is there nothing in the HTML to put in the
 *   form's place? A server that answers a post with "200 OK" and no body
 *   often labels it text/html: that is an acceptance, not a page.
 * @returns {'redirect' | 'content' | 'success' | 'invalid' | 'denied' | 'busy' | 'failure'}
 */
export function classify({ status, redirected, html, json, location, retryAfter, mode, sameOrigin, containsForm, empty = false }) {
  const ok = status >= 200 && status <= 299;
  // HTML is rendered only when the form asked for it and it is the
  // application's own (F-O3, F-O10).
  const renders = mode === 'html' && sameOrigin && html;

  if (redirected && renders && containsForm) return 'content'; // the form again, with its errors (F-O9)
  if (redirected && ok && html) return 'redirect';
  // A 2xx that names a place to go, and sends no data of its own. With a
  // JSON body the answer is the data (a REST 201 names what was created,
  // and an address of an API is not a page for a person).
  if (!redirected && mode === 'html' && ok && location && !json) return 'redirect';
  if (renders && (containsForm || (ok && !empty))) return 'content';
  if (ok) return 'success';
  if (json && INVALID_STATUSES.has(status)) return 'invalid';
  if (status === 401 || status === 403) return 'denied';
  if (status === 429 || (status === 503 && retryAfter)) return 'busy';
  return 'failure';
}

/**
 * A field name in any of the notations a server may use, as one path
 * (F-X3): `customer[email]`, `customer.email`, `Customer.Email`,
 * `#/customer/email` and `/customer/email` all give `customer.email`.
 * Two keys name the same field when their paths are equal.
 *
 * @param {string} key - A bracket name, a dotted name or a JSON Pointer
 * @returns {string} Segments joined by `.`, in lower case
 */
export function keyPath(key) {
  const text = String(key).trim();
  /** @type {string[]} */
  let segments;
  if (text.startsWith('#/') || text.startsWith('/')) {
    // A JSON Pointer (RFC 6901). Only as a URI fragment is it percent-encoded.
    let pointer = text;
    if (text.startsWith('#')) {
      pointer = text.slice(1);
      try {
        pointer = decodeURIComponent(pointer);
      } catch {
        // Not percent-encoded after all: read it as it stands.
      }
    }
    segments = pointer.split('/').slice(1).map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
  } else {
    segments = text.replace(/\]/g, '').split(/[.[]/);
  }
  while (segments.length > 1 && segments[segments.length - 1] === '') segments.pop();
  return segments.join('.').toLowerCase();
}

/**
 * A message as text: a string or a number, or a list of them joined with
 * a space. Anything else is not a message, and gives ''.
 * @param {unknown} value
 * @returns {string}
 */
function messageOf(value) {
  return (Array.isArray(value) ? value : [value])
    .filter((part) => typeof part === 'string' || typeof part === 'number')
    .map((part) => String(part).trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * The messages in an error response (F-X1, F-X2, F-X4): RFC 9457 problem
 * JSON with an `errors` list of `{ detail, pointer }`, or a map of field
 * name to a message or a list of messages under `errors`.
 *
 * For the form as a whole, the problem's `detail` is used; else its
 * `title`, when the problem has a `type` of its own (for `about:blank`
 * the title is only the status phrase); else `message`. An entry of the
 * list that points at no field is for the form too.
 *
 * @param {unknown} data - The parsed body
 * @returns {{ fields: { path: string, message: string }[], form: string[] }}
 */
export function readErrors(data) {
  /** @type {{ fields: { path: string, message: string }[], form: string[] }} */
  const read = { fields: [], form: [] };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return read;
  const problem = /** @type {Record<string, unknown>} */ (data);

  const ownType = typeof problem.type === 'string' && problem.type !== '' && problem.type !== 'about:blank';
  const lead = messageOf(problem.detail) || (ownType ? messageOf(problem.title) : '') || messageOf(problem.message);
  if (lead) read.form.push(lead);

  const errors = problem.errors;
  if (Array.isArray(errors)) {
    for (const entry of errors) {
      if (typeof entry !== 'object' || entry === null) {
        // A list of plain messages (Rails' `errors.full_messages`): each is for the form.
        const plain = messageOf(entry);
        if (plain) read.form.push(plain);
        continue;
      }
      const message = messageOf(entry.detail);
      if (!message) continue;
      if (typeof entry.pointer === 'string' && entry.pointer.trim() !== '') read.fields.push({ path: keyPath(entry.pointer), message });
      else read.form.push(message);
    }
  } else if (typeof errors === 'object' && errors !== null) {
    for (const [key, value] of Object.entries(errors)) {
      const message = messageOf(value);
      if (message) read.fields.push({ path: keyPath(key), message });
    }
  }
  return read;
}

/**
 * How long a `Retry-After` header asks to wait, in milliseconds: a whole
 * number of seconds, or an HTTP date. Never negative. null when there is
 * no header or it cannot be read.
 *
 * @param {string | null} value
 * @param {number} [now] - The current time, in milliseconds
 * @returns {number | null}
 */
export function retryDelay(value, now = Date.now()) {
  if (value == null) return null;
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  // An HTTP date starts with the day of the week. Date.parse alone would
  // take stray text ("2026", "-5") for a date.
  if (!/^(mon|tue|wed|thu|fri|sat|sun)/i.test(text)) return null;
  const date = Date.parse(text);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}
