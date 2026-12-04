/**
 * mask-init: Format inputs as user types via data attributes
 *
 * Enhances text-like inputs (text, tel, search) with data-mask to apply
 * formatting masks. Preset masks for US phone, credit card, US date, SSN and
 * ZIP. Custom masks via data-pattern (# = digit, A = letter, * = letter or
 * digit; any other character is a literal). Letters keep the case typed.
 *
 * A value that does not fit the mask is reported through
 * setCustomValidity, so `required` and form-field validation see it as
 * invalid. There are two ways not to fit:
 *   - incomplete: started, but shorter than the mask (or than a preset's
 *     minimum: a card number is complete from 15 digits);
 *   - it would have to be changed to fit. Such a value is left exactly as
 *     entered: a mask that drops or regroups a character turns one value
 *     into another without saying so.
 *
 * What "would have to be changed" means depends on how the value arrived:
 *   - Typed one character at a time, a character the mask does not accept
 *     is refused as it is typed, in front of the user. A value that grows
 *     past the mask is left as it is.
 *   - A whole value (pasted over everything, autofilled, set by script, or
 *     authored) is formatted only if nothing in it would be lost and its
 *     grouping would not change. "+45 12 34 56 78" is not "(451) 234-5678"
 *     and "1/5/2026" is not "15/20/26". See strictRaw().
 * data-raw-value mirrors the unformatted value for scripts; it is not
 * submitted (the form posts the formatted value).
 *
 * No maxlength is set. It would make the browser cut a pasted value before
 * the mask could see that it does not fit.
 *
 * @attr {string} data-mask - Mask type: "phone", "credit-card", "date", "ssn", "zip", "custom"
 * @attr {string} data-pattern - Custom pattern when data-mask="custom"
 * @attr {string} data-mask-message - Validation message for a value that does not fit the mask
 *
 * @example Preset mask
 * <input type="tel" data-mask="phone" placeholder="(555) 123-4567">
 *
 * @example Custom mask
 * <input type="text" data-mask="custom" data-pattern="AA-####" placeholder="AB-1234">
 */

import { registerInit, onFormReset } from './_init-registry.js';

const SELECTOR = 'input[data-mask]';

/** Input types whose value and selection API a mask can drive. */
const MASKABLE = new Set(['text', 'tel', 'search']);

const MASKS = {
  phone:         { pattern: '(###) ###-####', accept: /\d/ },
  // Card numbers run from 15 digits (American Express) to 19. A card
  // number is only its digits: how they were grouped (4-6-5 on an American
  // Express card) says nothing, so any grouping is read.
  'credit-card': { pattern: '#### #### #### #### ###', accept: /\d/, min: 15, anyGrouping: true },
  date:          { pattern: '##/##/####', accept: /\d/ },
  ssn:           { pattern: '###-##-####', accept: /\d/ },
  zip:           { pattern: '#####', accept: /\d/ },
};

const TOKEN_REGEX = { '#': /\d/, A: /[a-zA-Z]/, '*': /[a-zA-Z0-9]/ };

/** @type {WeakSet<HTMLInputElement>} */
const wired = new WeakSet();
/** Inputs waiting for a usable data-mask / data-pattern. */
const pending = new WeakSet();

function getMaskConfig(input) {
  const type = input.dataset.mask;
  if (MASKS[type]) return MASKS[type];
  if (type === 'custom' && input.dataset.pattern) {
    const pattern = input.dataset.pattern;
    // Build accept regex from token types present in pattern
    const parts = new Set();
    for (const ch of pattern) {
      if (ch === '#') parts.add('0-9');
      else if (ch === 'A') parts.add('a-zA-Z');
      else if (ch === '*') parts.add('a-zA-Z0-9');
    }
    const accept = parts.size > 0 ? new RegExp(`[${[...parts].join('')}]`) : /./;
    return { pattern, accept };
  }
  return null;
}

function isToken(ch) {
  return ch === '#' || ch === 'A' || ch === '*';
}

function acceptsChar(token, ch) {
  const regex = TOKEN_REGEX[token];
  return regex ? regex.test(ch) : false;
}

/** Number of token slots in a pattern (the length of a complete raw value). */
function tokenCount(pattern) {
  let n = 0;
  for (const ch of pattern) if (isToken(ch)) n++;
  return n;
}

function applyMask(raw, pattern) {
  let result = '';
  let rawIndex = 0;

  for (let i = 0; i < pattern.length && rawIndex < raw.length; i++) {
    const p = pattern[i];
    if (isToken(p)) {
      // Find next raw char that matches this token
      while (rawIndex < raw.length && !acceptsChar(p, raw[rawIndex])) {
        rawIndex++;
      }
      if (rawIndex < raw.length) {
        result += raw[rawIndex];
        rawIndex++;
      }
    } else {
      result += p;
    }
  }

  return result;
}

/**
 * Pull the user's characters out of a (possibly partly formatted) value by
 * walking it against the pattern: a character equal to the literal the
 * pattern expects at that point is the literal, not input. So the "1" in a
 * "+1 ###-####" pattern is never re-read as a typed digit.
 * Characters past the end of the pattern are kept (when accepted) so an
 * insertion in the middle can push the tail along; applyMask trims them.
 *
 * @param {string} value
 * @param {string} pattern
 * @param {RegExp} acceptRegex
 */
function extractRaw(value, pattern, acceptRegex) {
  let raw = '';
  let j = 0;
  for (const ch of value) {
    if (j < pattern.length && !isToken(pattern[j])) {
      if (ch === pattern[j]) { j++; continue; }
      // Literal missing from the value: skip past the run of literals.
      while (j < pattern.length && !isToken(pattern[j])) j++;
    }
    if (j < pattern.length) {
      if (acceptsChar(pattern[j], ch)) { raw += ch; j++; }
    } else if (acceptRegex.test(ch)) {
      raw += ch;
    }
  }
  return raw;
}

/** Separators people put in a value themselves. White space is one. */
const SEPARATOR = /[\s\-./()]/;

/**
 * Read a whole value against the mask, strictly. It fits only if
 * formatting it would lose nothing and regroup nothing:
 *
 *  - every character is taken by the next slot, or is a separator: white
 *    space, one of `- . / ( )`, or one of the mask's own literals;
 *  - a separator never falls inside one of the mask's groups. A person who
 *    writes "1/5/2026" or "45 12 34 56 78" has grouped the characters
 *    their own way, and moving them into the mask's groups would make a
 *    different value. A mask whose groups carry no meaning (a card number)
 *    turns this rule off;
 *  - a mask literal in its own place is always fine, so a value the mask
 *    formatted itself reads back unchanged.
 *
 * A character the mask accepts somewhere is never read as a separator,
 * even if the pattern also uses it as a literal ("1" in "+1 ###-####").
 *
 * @param {string} value
 * @param {string} pattern
 * @param {RegExp} acceptRegex - The characters the mask's slots take
 * @param {boolean} [anyGrouping] - Separators may fall anywhere
 * @returns {string | null} The characters for the slots, or null when the
 *   value does not fit. A result longer than the mask is too long for it.
 */
function strictRaw(value, pattern, acceptRegex, anyGrouping = false) {
  const literals = new Set([...pattern].filter((ch) => !isToken(ch)));
  let raw = '';
  let j = 0;
  for (const ch of value) {
    // A literal where the mask has it.
    if (j < pattern.length && !isToken(pattern[j]) && ch === pattern[j]) { j++; continue; }

    if (!acceptRegex.test(ch) && (SEPARATOR.test(ch) || literals.has(ch))) {
      const insideGroup = j > 0 && j < pattern.length && isToken(pattern[j]) && isToken(pattern[j - 1]);
      if (insideGroup && !anyGrouping) return null;
      continue;
    }

    // A character meant as input. Step over literals the value left out.
    while (j < pattern.length && !isToken(pattern[j])) j++;
    if (j >= pattern.length) { raw += ch; continue; } // past the end: too long
    if (!acceptsChar(pattern[j], ch)) return null; // the mask has no place for it
    raw += ch;
    j++;
  }
  return raw;
}

/** Edits made one character at a time, in front of the user. */
function isTyping(inputType) {
  return inputType === 'insertText'
    || inputType === 'insertCompositionText'
    || inputType === 'insertFromComposition'
    || inputType.startsWith('delete');
}

/** Caret index just after the Nth user character (N = 0: first token slot). */
function caretFor(n, formatted, pattern) {
  let counted = 0;
  let pos = 0;
  if (n > 0) {
    for (let i = 0; i < formatted.length; i++) {
      if (isToken(pattern[i])) {
        counted++;
        if (counted === n) { pos = i + 1; break; }
      }
    }
    if (counted < n) pos = formatted.length;
  }
  // Skip trailing literals so the caret lands on the next token slot.
  while (pos < pattern.length && pos < formatted.length && !isToken(pattern[pos])) pos++;
  return pos;
}

function isAllDigits(pattern) {
  for (const ch of pattern) {
    if (isToken(ch) && ch !== '#') return false;
  }
  return true;
}

/**
 * Enhance a single input with mask behavior
 * @param {HTMLInputElement} input
 */
function enhanceInput(input) {
  if (wired.has(input)) return;
  if (!MASKABLE.has(input.type)) return;

  const config = getMaskConfig(input);
  if (!config) {
    // Unknown preset / custom without a pattern: try again when the
    // attributes are fixed instead of marking the input done.
    input.removeAttribute('data-mask-init');
    if (!pending.has(input)) {
      pending.add(input);
      const retry = new MutationObserver(() => {
        if (!getMaskConfig(input)) return;
        retry.disconnect();
        pending.delete(input);
        enhanceInput(input);
      });
      retry.observe(input, { attributes: true, attributeFilter: ['data-mask', 'data-pattern', 'type'] });
    }
    return;
  }

  wired.add(input);
  input.setAttribute('data-mask-init', '');

  const { pattern } = config;
  const acceptRegex = config.accept;
  const slots = tokenCount(pattern);
  /** The shortest value that counts as complete. */
  const complete = config.min ?? slots;

  // Auto-set inputmode for digit-only masks
  if (isAllDigits(pattern) && !input.getAttribute('inputmode')) {
    input.setAttribute('inputmode', 'numeric');
  }

  let composing = false;
  /** Value and edit type captured just before each edit. */
  let before = null;
  let inputType = '';
  /** Did the edit replace everything that was there (or was the field empty)? */
  let replacedAll = false;
  /**
   * The value is a whole one that did not fit and was left as entered. Until
   * it fits, every edit is read strictly: reformatting it on the next
   * keystroke would do the very thing it was spared.
   */
  let asEntered = false;
  /** The message we set for a value that does not fit, so we never clear someone else's. */
  let ownMessage = '';

  /**
   * @param {boolean} [fits] - false when the value was left as entered
   */
  function validate(fits = true) {
    const raw = input.dataset.rawValue || '';
    const incomplete = raw.length > 0 && raw.length < complete;
    const misfit = !fits || raw.length > slots;
    if (incomplete || misfit) {
      const hint = input.getAttribute('placeholder');
      if (input.dataset.maskMessage) {
        ownMessage = input.dataset.maskMessage;
      } else if (misfit) {
        ownMessage = hint ? `Enter a value like ${hint}.` : 'Enter a value in the expected format.';
      } else {
        ownMessage = hint ? `Enter the complete value, like ${hint}.` : 'Enter the complete value.';
      }
      input.setCustomValidity(ownMessage);
    } else if (ownMessage && input.validationMessage === ownMessage) {
      input.setCustomValidity('');
      ownMessage = '';
    }
  }

  /**
   * A value that would have to be changed to fit is left exactly as it is
   * and marked invalid.
   * @param {boolean} whole - It arrived as a whole value (see asEntered)
   */
  function leaveAsEntered(whole) {
    asEntered = whole;
    input.dataset.rawValue = extractRaw(input.value, pattern, acceptRegex);
    validate(false);
  }

  /**
   * Read the current value as a whole one and format it if it fits.
   * @returns {string | null} The formatted value, or null when it was left as entered
   */
  function formatWhole() {
    const raw = strictRaw(input.value, pattern, acceptRegex, config.anyGrouping === true);
    if (raw === null || raw.length > slots) {
      leaveAsEntered(true);
      return null;
    }
    const formatted = applyMask(raw, pattern);
    // Only write when it changes: a .value write marks the control dirty.
    if (input.value !== formatted) input.value = formatted;
    input.dataset.rawValue = raw;
    asEntered = false;
    validate();
    return formatted;
  }

  /** Format the whole current value (init, reset, programmatic). */
  function formatAll() {
    formatWhole();
  }

  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; handleFormat(null); });
  input.addEventListener('beforeinput', (e) => {
    before = input.value;
    inputType = /** @type {InputEvent} */ (e).inputType || '';
    replacedAll = input.value === ''
      || (input.selectionStart === 0 && input.selectionEnd === input.value.length);
  });

  /**
   * @param {Event | null} event - The input event, or null at the end of a composition
   */
  function handleFormat(event) {
    if (composing) return;

    // What beforeinput announced counts only if this is the input event
    // that completes it. An announced edit that never happened (Backspace
    // in an empty field, an edit another script cancelled) would otherwise
    // make a later autofill look like typing.
    const completes = event === null
      || (before !== null && /** @type {InputEvent} */ (event).inputType === inputType);
    if (!completes) {
      before = null;
      inputType = '';
      replacedAll = false;
    }

    // A whole value: no edit was announced (autofill, a script), or
    // something other than typing replaced everything (a paste, a drop).
    // And any edit to a value that was left as entered, until it fits.
    const whole = inputType === '' || (!isTyping(inputType) && replacedAll);
    if (whole || asEntered) {
      before = null;
      inputType = '';
      // The caret stays after the same user character: at the end when the
      // whole value was replaced, and where the user is working when they
      // are correcting a value that was left as entered.
      const at = input.selectionStart ?? input.value.length;
      const charsBefore = extractRaw(input.value.slice(0, at), pattern, acceptRegex).length;
      const formatted = formatWhole();
      if (formatted !== null && document.activeElement === input) {
        const pos = caretFor(charsBefore, formatted, pattern);
        input.setSelectionRange(pos, pos);
      }
      return;
    }

    // User characters before the caret, read with the same pattern walk.
    const cursor = input.selectionStart ?? input.value.length;
    let rawBefore = extractRaw(input.value.slice(0, cursor), pattern, acceptRegex).length;
    let raw = extractRaw(input.value, pattern, acceptRegex);

    // Backspace / Delete over a literal only: the reformat would put it
    // straight back and the caret would stall. Remove the neighbouring
    // user character instead, as the user meant.
    // (Only when the value before the edit was a formatted one: a value
    // that was left as entered has no literals of ours to put back.)
    const oldRaw = before != null ? extractRaw(before, pattern, acceptRegex) : null;
    if (oldRaw != null && oldRaw.length <= slots && raw === oldRaw && before !== input.value) {
      if (inputType === 'deleteContentBackward' && rawBefore > 0) {
        raw = raw.slice(0, rawBefore - 1) + raw.slice(rawBefore);
        rawBefore--;
      } else if (inputType === 'deleteContentForward' && rawBefore < raw.length) {
        raw = raw.slice(0, rawBefore) + raw.slice(rawBefore + 1);
      }
    }
    before = null;
    inputType = '';

    // Typed past the end of the mask: left as it is. The characters before
    // the last one were formatted by the mask, so a correction is read the
    // ordinary way and formats again.
    if (raw.length > slots) {
      leaveAsEntered(false);
      return;
    }
    const formatted = applyMask(raw, pattern);

    input.value = formatted;
    input.dataset.rawValue = raw;
    validate();

    const pos = caretFor(Math.min(rawBefore, raw.length), formatted, pattern);
    if (document.activeElement === input) input.setSelectionRange(pos, pos);
  }

  input.addEventListener('input', handleFormat);
  // Reset restores the authored default, which may be unformatted.
  onFormReset(input, formatAll);

  formatAll();
}

/**
 * Initialize mask inputs within a root element
 * @param {Element|Document} root
 */
function initMaskInputs(root = document) {
  root.querySelectorAll(SELECTOR).forEach((el) => enhanceInput(/** @type {HTMLInputElement} */ (el)));
}

registerInit(SELECTOR, enhanceInput);

export { initMaskInputs };
