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
