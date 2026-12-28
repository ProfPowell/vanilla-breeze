/**
 * vb-tune — Metadata-driven live dev tuning panel for Vanilla Breeze.
 *
 * Dev-only utility: drop a single `<script type="module">` tag onto a page to
 * live-tune CSS custom properties and HTML/data-* attributes, then copy a
 * clean JSON patch and remove the script tag before shipping.
 *
 * @example
 * <script type="module" src="/src/labs/vb-tune.js"
 *   data-tokens="--hue-primary --radius-m --size-unit"
 *   data-attrs="main:data-layout-gap section.hero:data-layout-max"></script>
 */

const TOKEN_NAME_RE = /^--[A-Za-z0-9_-]+$/;
const ATTR_NAME_RE = /^[a-z][a-z0-9-]*$/i;
const SAFE_SELECTOR_RE = /^[^\r\n{};<>]{1,160}$/;
const NUMERIC_VALUE_RE = /^(-?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]*)$/i;
const VAR_REF_RE = /^var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,[^)]*)?\)$/;
const CSS_MATH_FN_RE = /^(?:clamp|calc|min|max)\(/i;
const SAFE_COLOR_HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const SAFE_COLOR_FN_RE = /^(?:rgb|rgba|hsl|hsla|oklch|oklab|lch|lab|hwb|color)\([0-9a-zA-Z.,%/\s+-]{1,96}\)$/;
const SAFE_TEXT_VALUE_RE = /^[a-zA-Z0-9._%+\-,#()/\s-]{0,128}$/;
const UNSAFE_CSS_VALUE_RE = /(?:url|expression|javascript|import|behavior)\s*\(|[;{}<>"'\r\n]/i;
const VALID_POSITIONS = new Set(['bottom-right', 'top-right', 'bottom-left', 'top-left']);
const UNSET_SENTINEL = '__vb_tune_unset__';
const BARE_SENTINEL = '__vb_tune_bare__';
const TUNE_SCRIPT_SRC_RE =
  /(?:^|\/)(?:vb-tune|vanilla-breeze-tune)(?:\.min)?\.m?js(?:[?#]|$)|(?:^|\/)vanilla-breeze(?:@[^/]+)?\/labs-tune(?:[/?#]|$)/i;

/**
 * @typedef {{ selector: string, name: string }} ParsedSpec
 * @typedef {{ name: string, syntax: string, inherits: boolean, initialValue: string }} PropertyRuleInfo
 * @typedef {{ value: string, label: string }} SelectOption
 * @typedef {{
 *   name: string,
 *   control: 'range' | 'number' | 'select' | 'color' | 'text',
 *   min?: number,
 *   max?: number,
 *   step?: number,
 *   unit?: string,
 *   options?: SelectOption[],
 *   syntax?: string,
 *   initialValue?: string
 * }} TokenControlSpec
 * @typedef {{
 *   name: string,
 *   control: 'select' | 'checkbox' | 'text',
 *   options?: string[],
 *   boolean?: boolean,
 *   omit?: boolean,
 *   optional?: boolean
 * }} AttrControlSpec
 * @typedef {{
 *   globalAttrs?: Record<string, { enum?: string[], boolean?: boolean, omit?: boolean }>,
 *   elementAttrs?: Record<string, Record<string, { enum?: string[], boolean?: boolean, omit?: boolean }>>,
 *   tokens?: Record<string, {
 *     control?: 'range' | 'number' | 'select' | 'color' | 'text',
 *     min?: number,
 *     max?: number,
 *     step?: number,
 *     unit?: string,
 *     options?: Array<string | SelectOption>
 *   }>
 * }} TuneMeta
 * @typedef {{
 *   selector?: string,
 *   name: string,
 *   from: string,
 *   to: string,
 *   spec?: TokenControlSpec
 * }} TokenPatchInput
 * @typedef {{
 *   selector: string,
 *   name: string,
 *   from: string | boolean | null,
 *   to: string | boolean | null,
 *   spec?: AttrControlSpec
 * }} AttrPatchInput
 * @typedef {{
 *   tokens: Array<{ selector?: string, name: string, from: string, to: string }>,
 *   attrs: Array<{ selector: string, name: string, from: string | boolean | null, to: string | boolean | null }>
 * }} TunePatch
 * @typedef {{
 *   selector: string,
 *   name: string,
 *   spec: TokenControlSpec,
 *   from: string,
 *   to: string,
 *   targets: Array<{ el: HTMLElement, originalInline: string }>,
 *   updateUi?: () => void
 * }} TokenState
 * @typedef {{
 *   selector: string,
 *   name: string,
 *   spec: AttrControlSpec,
 *   from: string | boolean | null,
 *   to: string | boolean | null,
 *   targets: Array<{ el: Element, originalValue: string | null }>,
 *   updateUi?: () => void
 * }} AttrState
 */

/**
 * Parse a `data-tokens` attribute string into `{ selector, name }` entries.
 * Supports `--token` (defaults to `:root`) and `selector:--token`.
 *
 * @param {string | null | undefined} raw
 * @returns {ParsedSpec[]}
 */
export function parseSpec(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  /** @type {ParsedSpec[]} */
  const results = [];
  const seen = new Set();

  for (const part of raw.trim().split(/[\s,]+/)) {
    if (!part) continue;
    let selector = ':root';
    let name = '';

    if (TOKEN_NAME_RE.test(part)) {
      name = part;
    } else {
      const match = part.match(/^(.+):(--[A-Za-z0-9_-]+)$/);
      if (!match) continue;
      selector = match[1].trim() || ':root';
      name = match[2];
    }

    if (!SAFE_SELECTOR_RE.test(selector) || !TOKEN_NAME_RE.test(name)) continue;
    const key = `${selector}\0${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({ selector, name });
  }

  return results;
}

/**
 * Parse a `data-attrs` attribute string into `{ selector, name }` entries.
 * Expects `selector:attribute-name` tokens separated by whitespace.
 *
 * @param {string | null | undefined} raw
 * @returns {ParsedSpec[]}
 */
export function parseAttrSpec(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  /** @type {ParsedSpec[]} */
  const results = [];
  const seen = new Set();

  for (const part of raw.trim().split(/[\s,]+/)) {
    if (!part) continue;
    const match = part.match(/^(.+):([a-z][a-z0-9-]*)$/i);
    if (!match) continue;
    const selector = match[1].trim();
    const name = match[2].toLowerCase();
    if (!selector || !SAFE_SELECTOR_RE.test(selector) || !ATTR_NAME_RE.test(name)) continue;
    const key = `${selector}\0${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({ selector, name });
  }

  return results;
}

/**
 * Check whether a CSSRule represents an `@property` registration.
 *
 * @param {unknown} rule
 * @returns {boolean}
 */
function isPropertyRule(rule) {
  if (!rule || typeof rule !== 'object') return false;
  const PropertyRuleCtor = /** @type {Record<string, unknown>} */ (globalThis).CSSPropertyRule;
  if (typeof PropertyRuleCtor === 'function' && rule instanceof PropertyRuleCtor) {
    return true;
  }
  const candidate = /** @type {Record<string, unknown>} */ (rule);
  if (candidate.constructor?.name === 'CSSPropertyRule') return true;
  return (
    typeof candidate.name === 'string' &&
    candidate.name.startsWith('--') &&
    typeof candidate.syntax === 'string'
  );
}

/**
 * Walk a CSSRuleList collecting `@property` rules.
 *
 * @param {ArrayLike<unknown> | Iterable<unknown>} rules
 * @param {Record<string, PropertyRuleInfo>} out
 */
function walkRuleList(rules, out) {
  const list = Array.from(rules);
  for (const rule of list) {
    if (isPropertyRule(rule)) {
      const propRule = /** @type {{ name: string, syntax?: string, inherits?: boolean, initialValue?: string }} */ (rule);
      if (TOKEN_NAME_RE.test(propRule.name)) {
        out[propRule.name] = {
          name: propRule.name,
          syntax: String(propRule.syntax ?? '*').trim(),
          inherits: Boolean(propRule.inherits),
          initialValue: String(propRule.initialValue ?? '').trim(),
        };
      }
      continue;
    }

    const nested = /** @type {{ cssRules?: ArrayLike<unknown> }} */ (rule);
    if (nested && typeof nested === 'object' && 'cssRules' in nested) {
      try {
        if (nested.cssRules) walkRuleList(nested.cssRules, out);
      } catch {
        // Cross-origin or inaccessible nested rule list; skip gracefully.
      }
    }
  }
}

/**
 * Inspect stylesheets for `CSSPropertyRule` entries, safely catching
 * `SecurityError` on cross-origin stylesheets without CORS headers.
 *
 * @param {ArrayLike<unknown> | Iterable<unknown>} [styleSheets]
 * @returns {Record<string, PropertyRuleInfo>}
 */
export function discoverPropertyRules(styleSheets) {
  /** @type {Record<string, PropertyRuleInfo>} */
  const found = {};
  const sheets = styleSheets ?? (typeof document !== 'undefined' ? document.styleSheets : []);
  if (!sheets) return found;

  for (const sheet of Array.from(sheets)) {
    if (!sheet || typeof sheet !== 'object') continue;
    try {
      const rules = /** @type {{ cssRules?: ArrayLike<unknown> }} */ (sheet).cssRules;
      if (rules) walkRuleList(rules, found);
    } catch {
      // Cross-origin stylesheet throws SecurityError on cssRules access.
    }
  }

  return found;
}

/**
 * Parse a numeric CSS value with optional unit.
 *
 * @param {string | number | null | undefined} value
 * @returns {{ num: number, unit: string } | null}
 */
function parseNumeric(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { num: value, unit: '' };
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = trimmed.match(NUMERIC_VALUE_RE);
  if (!match) return null;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num)) return null;
  return { num, unit: match[2].toLowerCase() };
}

/**
 * Normalize a CSS `@property` syntax string (strips outer quotes).
 *
 * @param {string | undefined} syntax
 * @returns {string}
 */
function normalizeSyntax(syntax) {
  return String(syntax ?? '').trim().replace(/^['"]|['"]$/g, '').trim().toLowerCase();
}

/**
 * Map a `@property` rule syntax + initialValue to a baseline control spec.
 *
 * @param {PropertyRuleInfo | undefined} rule
 * @returns {Partial<TokenControlSpec>}
 */
function controlFromPropertyRule(rule) {
  if (!rule) return {};
  const syntax = normalizeSyntax(rule.syntax);
  const parsedInitial = parseNumeric(rule.initialValue);

  if (syntax.includes('<color>')) {
    return { control: 'color', syntax, initialValue: rule.initialValue };
  }
  if (syntax.includes('<angle>')) {
    return {
      control: 'range',
      min: 0,
      max: 360,
      step: 1,
      unit: parsedInitial?.unit || 'deg',
      syntax,
      initialValue: rule.initialValue,
    };
  }
  if (syntax.includes('<percentage>')) {
    return {
      control: 'range',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      syntax,
      initialValue: rule.initialValue,
    };
  }
  if (syntax.includes('<time>')) {
    const unit = parsedInitial?.unit || 'ms';
    return {
      control: 'range',
      min: 0,
      max: unit === 's' ? 2 : 1000,
      step: unit === 's' ? 0.05 : 25,
      unit,
      syntax,
      initialValue: rule.initialValue,
    };
  }
  if (syntax.includes('<length-percentage>') || syntax.includes('<length>')) {
    const unit = parsedInitial?.unit || 'px';
    const isRem = unit === 'rem' || unit === 'em';
    return {
      control: 'range',
      min: 0,
      max: isRem ? 32 : 64,
      step: isRem ? 0.25 : 1,
      unit,
      syntax,
      initialValue: rule.initialValue,
    };
  }
  if (syntax.includes('<number>') || syntax.includes('<integer>')) {
    const initial = parsedInitial?.num;
    const isFraction =
      syntax.includes('<number>') &&
      initial !== undefined &&
      initial > 0 &&
      initial <= 1 &&
      !Number.isInteger(initial);
    return {
      control: 'range',
      min: 0,
      max: isFraction ? 1 : Math.max(100, initial !== undefined ? Math.ceil(initial * 2) : 100),
      step: isFraction ? 0.01 : 1,
      unit: '',
      syntax,
      initialValue: rule.initialValue,
    };
  }

  return { control: 'text', unit: '', syntax, initialValue: rule.initialValue };
}

/**
 * Normalize select options to `{ value, label }` objects.
 *
 * @param {Array<string | SelectOption> | undefined} options
 * @returns {SelectOption[]}
 */
function normalizeSelectOptions(options) {
  if (!Array.isArray(options)) return [];
  /** @type {SelectOption[]} */
  const out = [];
  for (const item of options) {
    if (typeof item === 'string') {
      out.push({ value: item, label: item });
    } else if (item && typeof item === 'object' && typeof item.value === 'string') {
      out.push({
        value: item.value,
        label: typeof item.label === 'string' && item.label ? item.label : item.value,
      });
    }
  }
  return out;
}

/**
 * Resolve a CSS custom property into a control specification by merging
 * discovered `@property` rules with `vb-tune-meta.json` ranges.
 *
 * @param {string} name
 * @param {TuneMeta} [meta]
 * @param {Record<string, PropertyRuleInfo> | Map<string, PropertyRuleInfo>} [propertyRules]
 * @returns {TokenControlSpec}
 */
export function resolveTokenControl(name, meta = {}, propertyRules = {}) {
  const propRule =
    propertyRules instanceof Map ? propertyRules.get(name) : propertyRules?.[name];
  const fromRule = controlFromPropertyRule(propRule);
  const curated = meta?.tokens?.[name];

  /** @type {TokenControlSpec} */
  const spec = {
    name,
    control: curated?.control ?? fromRule.control ?? 'text',
  };

  if (fromRule.syntax !== undefined) spec.syntax = fromRule.syntax;
  if (fromRule.initialValue !== undefined) spec.initialValue = fromRule.initialValue;

  if (spec.control === 'range' || spec.control === 'number') {
    spec.min = curated?.min ?? fromRule.min ?? 0;
    spec.max = curated?.max ?? fromRule.max ?? 100;
    spec.step = curated?.step ?? fromRule.step ?? 1;
    spec.unit = curated?.unit ?? fromRule.unit ?? '';
  } else if (spec.control === 'select') {
    spec.options = normalizeSelectOptions(curated?.options);
  } else if (spec.control === 'text') {
    spec.unit = curated?.unit ?? fromRule.unit ?? '';
  }

  return spec;
}

/**
 * Resolve an element + attribute pair into a control specification using
 * `elementAttrs[tag][attr]` → `globalAttrs[attr]` → fallback text/boolean control.
 *
 * @param {string} tagName
 * @param {string} attrName
 * @param {TuneMeta} [meta]
 * @returns {AttrControlSpec}
 */
export function resolveAttrControl(tagName, attrName, meta = {}) {
  const tag = String(tagName || '').toLowerCase();
  const attr = String(attrName || '').toLowerCase();
  const rawSpec = meta?.elementAttrs?.[tag]?.[attr] ?? meta?.globalAttrs?.[attr];

  if (rawSpec && Array.isArray(rawSpec.enum) && rawSpec.enum.length > 0) {
    return {
      name: attr,
      control: 'select',
      options: rawSpec.enum.filter((v) => typeof v === 'string'),
      omit: Boolean(rawSpec.omit),
      optional: true,
    };
  }

  if (rawSpec && rawSpec.boolean === true) {
    return {
      name: attr,
      control: 'checkbox',
      boolean: true,
    };
  }

  return {
    name: attr,
    control: 'text',
    optional: true,
  };
}

/**
 * Validate a CSS token value against its resolved control spec.
 *
 * @param {string} value
 * @param {TokenControlSpec | undefined} spec
 * @returns {boolean}
 */
function isValidTokenValue(value, spec) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || UNSAFE_CSS_VALUE_RE.test(trimmed)) return false;

  if (!spec) {
    return SAFE_TEXT_VALUE_RE.test(trimmed);
  }

  if (spec.control === 'range' || spec.control === 'number') {
    const parsed = parseNumeric(trimmed);
    if (!parsed) return false;
    const expectedUnit = String(spec.unit ?? '').toLowerCase();
    if (parsed.unit !== expectedUnit) return false;
    const eps = 1e-9;
    if (typeof spec.min === 'number' && parsed.num < spec.min - eps) return false;
    if (typeof spec.max === 'number' && parsed.num > spec.max + eps) return false;
    return true;
  }

  if (spec.control === 'select') {
    const allowed = new Set((spec.options ?? []).map((opt) => opt.value));
    return allowed.has(trimmed);
  }

  if (spec.control === 'color') {
    if (trimmed === 'transparent' || SAFE_COLOR_HEX_RE.test(trimmed)) return true;
    if (/^oklch\(/i.test(trimmed)) {
      if (oklchToHex(trimmed) !== null) return true;
      return /^oklch\(\s*from\s+/i.test(trimmed) && SAFE_COLOR_FN_RE.test(trimmed);
    }
    return SAFE_COLOR_FN_RE.test(trimmed);
  }

  return SAFE_TEXT_VALUE_RE.test(trimmed);
}

/**
 * Validate an attribute value against its resolved control spec.
 *
 * @param {string | boolean | null} value
 * @param {AttrControlSpec | undefined} spec
 * @returns {boolean}
 */
function isValidAttrValue(value, spec) {
  if (spec?.control === 'checkbox') {
    return typeof value === 'boolean';
  }
  if (value === null) {
    return spec?.optional !== false;
  }
  if (typeof value !== 'string') return false;
  if (UNSAFE_CSS_VALUE_RE.test(value)) return false;

  if (spec?.control === 'select') {
    if (value === '' && spec.omit) return true;
    return Array.isArray(spec.options) && spec.options.includes(value);
  }

  return SAFE_TEXT_VALUE_RE.test(value);
}

/**
 * Sanitize a `from` value so only clean primitives are emitted in patches.
 *
 * @param {unknown} value
 * @returns {string | boolean | null}
 */
function sanitizeFromValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value;
  return String(value).replace(/[\r\n]/g, ' ').trim();
}

/**
 * Build a strictly data-only, validated patch JSON object from tracked
 * token and attribute entries. Unchanged or invalid entries are omitted.
 *
 * @param {{ tokens?: TokenPatchInput[], attrs?: AttrPatchInput[] }} [input]
 * @returns {TunePatch}
 */
export function buildPatch(input = {}) {
  /** @type {TunePatch['tokens']} */
  const tokens = [];
  /** @type {TunePatch['attrs']} */
  const attrs = [];

  for (const entry of input.tokens ?? []) {
    if (!entry || !TOKEN_NAME_RE.test(entry.name)) continue;
    const selector = entry.selector ? String(entry.selector).trim() : ':root';
    if (!SAFE_SELECTOR_RE.test(selector)) continue;

    const from = String(entry.from ?? '').replace(/[\r\n]/g, ' ').trim();
    const to = String(entry.to ?? '').trim();
    if (from === to) continue;
    if (!isValidTokenValue(to, entry.spec)) continue;

    /** @type {{ selector?: string, name: string, from: string, to: string }} */
    const patchEntry = { name: entry.name, from, to };
    if (selector && selector !== ':root') {
      patchEntry.selector = selector;
    }
    tokens.push(patchEntry);
  }

  for (const entry of input.attrs ?? []) {
    if (!entry || !ATTR_NAME_RE.test(entry.name)) continue;
    const selector = String(entry.selector ?? '').trim();
    if (!selector || !SAFE_SELECTOR_RE.test(selector)) continue;

    const isBool = entry.spec?.control === 'checkbox';
    const from = isBool ? Boolean(entry.from) : sanitizeFromValue(entry.from);
    const to = isBool
      ? typeof entry.to === 'boolean'
        ? entry.to
        : entry.to === null
          ? false
          : entry.to === ''
            ? true
            : entry.to
      : entry.to === null
        ? null
        : typeof entry.to === 'string'
          ? entry.to.trim()
          : entry.to;

    if (from === to) continue;
    if (!isValidAttrValue(/** @type {string | boolean | null} */ (to), entry.spec)) continue;

    attrs.push({
      selector,
      name: entry.name.toLowerCase(),
      from,
      to: /** @type {string | boolean | null} */ (to),
    });
  }

  return { tokens, attrs };
}

/**
 * Format a validated `TunePatch` as copy-ready CSS blocks grouped by selector,
 * followed by concise HTML attribute comment lines when attribute changes exist.
 *
 * @param {TunePatch | null | undefined} patch
 * @returns {string}
 */
export function formatPatchCss(patch) {
  const tokens = Array.isArray(patch?.tokens) ? patch.tokens : [];
  const attrs = Array.isArray(patch?.attrs) ? patch.attrs : [];
  if (tokens.length === 0 && attrs.length === 0) {
    return '/* No changes */';
  }

  /** @type {string[]} */
  const blocks = [];

  if (tokens.length > 0) {
    /** @type {Map<string, Array<{ name: string, to: string }>>} */
    const bySelector = new Map();
    for (const entry of tokens) {
      if (!entry || !entry.name) continue;
      const selector = entry.selector && entry.selector.trim() ? entry.selector.trim() : ':root';
      let list = bySelector.get(selector);
      if (!list) {
        list = [];
        bySelector.set(selector, list);
      }
      list.push({ name: entry.name, to: entry.to });
    }

    for (const [selector, decls] of bySelector.entries()) {
      const lines = decls.map((d) => `  ${d.name}: ${d.to};`);
      blocks.push(`${selector} {\n${lines.join('\n')}\n}`);
    }
  }

  if (attrs.length > 0) {
    const attrLines = attrs.map((entry) => {
      let desc;
      if (entry.to === null || entry.to === false) {
        desc = `${entry.name} (remove)`;
      } else if (entry.to === true || entry.to === '') {
        desc = `${entry.name} (add)`;
      } else {
        desc = `${entry.name}="${entry.to}"`;
      }
      const safe = `${entry.selector}: ${desc}`.replace(/\*\//g, '* /');
      return ` * ${safe}`;
    });
    blocks.push(`/* HTML attributes:\n${attrLines.join('\n')}\n */`);
  }

  return blocks.join('\n\n');
}

/**
 * Format a numeric value cleanly for CSS output, avoiding floating-point noise.
 *
 * @param {number} num
 * @param {number} step
 * @param {string} unit
 * @returns {string}
 */
function formatNumberWithUnit(num, step, unit) {
  const stepStr = String(step);
  const decimals = stepStr.includes('.') ? stepStr.split('.')[1].length : 0;
  const rounded = Number(num.toFixed(Math.min(decimals + 2, 6)));
  return `${rounded}${unit}`;
}

/**
 * Convert a parsed CSS length into the control's expected unit when possible.
 *
 * @param {string} raw
 * @param {string} targetUnit
 * @param {number} rootFontSize
 * @returns {number | null}
 */
function toControlNumber(raw, targetUnit, rootFontSize) {
  const parsed = parseNumeric(raw);
  if (!parsed) return null;
  if (parsed.unit === targetUnit || !targetUnit) return parsed.num;
  if (parsed.unit === 'rem' && targetUnit === 'px') return parsed.num * rootFontSize;
  if (parsed.unit === 'px' && targetUnit === 'rem') return parsed.num / rootFontSize;
  if (parsed.unit === 's' && targetUnit === 'ms') return parsed.num * 1000;
  if (parsed.unit === 'ms' && targetUnit === 's') return parsed.num / 1000;
  return parsed.num;
}

/**
 * Normalize CSS spacing and leading-dot decimals (e.g. `.4` -> `0.4`) so
 * minified computed values compare reliably against token definitions.
 *
 * @param {string} value
 * @returns {string}
 */
function normalizeCssValue(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(^|[\s,(+-])\.(\d)/g, '$10.$2');
}

/**
 * Match a computed token value (e.g. `cubic-bezier(.4, 0, .2, 1)`) back to a
 * semantic `var(--...)` option when one of the select options resolves to the
 * same computed value.
 *
 * @param {string} initialVal
 * @param {SelectOption[]} options
 * @param {(varName: string) => string} [resolveCssVar]
 * @returns {string}
 */
export function resolveSelectInitialValue(initialVal, options, resolveCssVar) {
  if (!initialVal || !Array.isArray(options) || options.length === 0) return initialVal;
  if (options.some((opt) => opt.value === initialVal)) return initialVal;

  const target = normalizeCssValue(initialVal);
  for (const opt of options) {
    if (normalizeCssValue(opt.value) === target) return opt.value;
    const varMatch = opt.value.match(VAR_REF_RE);
    if (varMatch && typeof resolveCssVar === 'function') {
      const resolved = resolveCssVar(varMatch[1]);
      if (resolved && normalizeCssValue(resolved) === target) {
        return opt.value;
      }
    }
  }
  return initialVal;
}

/**
 * Split top-level comma-separated arguments inside a CSS function body.
 *
 * @param {string} body
 * @returns {string[]}
 */
function splitTopLevelArgs(body) {
  /** @type {string[]} */
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of body) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Measure a CSS math length expression (`clamp()`, `calc()`, `min()`, `max()`)
 * in the live browser layout engine using an isolated hidden probe element.
 *
 * @param {string} raw
 * @param {string} targetUnit
 * @param {number} rootFontSize
 * @param {Document | null | undefined} doc
 * @param {Window | null | undefined} win
 * @param {HTMLElement | null | undefined} hostEl
 * @returns {number | null}
 */
function measureCssLength(raw, targetUnit, rootFontSize, doc, win, hostEl) {
  if (!doc || !win || typeof win.getComputedStyle !== 'function') return null;
  if (!['px', 'rem', 'em', 'ch'].includes(targetUnit)) return null;
  const container =
    (hostEl && hostEl !== doc.documentElement ? hostEl : doc.body) ?? doc.documentElement;
  if (!container || typeof doc.createElement !== 'function') return null;

  const probe = doc.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText =
    'position:absolute;inset:0 auto auto 0;visibility:hidden;pointer-events:none;border:0;padding:0;margin:0;box-sizing:content-box;';
  probe.style.width = raw;

  try {
    container.appendChild(probe);
    const computed = win.getComputedStyle(probe);
    const px = Number.parseFloat(computed.width);
    if (!Number.isFinite(px)) return null;
    if (targetUnit === 'px') return px;
    if (targetUnit === 'rem') return px / rootFontSize;
    if (targetUnit === 'em') {
      const fontSize = Number.parseFloat(computed.fontSize) || rootFontSize;
      return px / fontSize;
    }
    if (targetUnit === 'ch') {
      probe.style.width = '1ch';
      const chPx = Number.parseFloat(win.getComputedStyle(probe).width);
      return Number.isFinite(chPx) && chPx > 0 ? px / chPx : null;
    }
  } catch {
    return null;
  } finally {
    probe.remove();
  }
  return null;
}

/**
 * Resolve a CSS token value (including minified decimals and `clamp()`/`calc()`
 * expressions) into the control's numeric unit.
 *
 * @param {string} raw
 * @param {string} targetUnit
 * @param {number} rootFontSize
 * @param {{ doc?: Document | null, win?: Window | null, el?: HTMLElement | null, step?: number }} [context]
 * @returns {number | null}
 */
export function resolveControlNumber(raw, targetUnit, rootFontSize, context = {}) {
  const direct = toControlNumber(raw, targetUnit, rootFontSize);
  if (direct !== null) return direct;

  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!CSS_MATH_FN_RE.test(trimmed)) return null;

  const snapToStep = (/** @type {number} */ val) => {
    const step = context.step;
    if (typeof step === 'number' && Number.isFinite(step) && step > 0) {
      const stepStr = String(step);
      const decimals = stepStr.includes('.') ? stepStr.split('.')[1].length : 0;
      const snapped = Math.round(val / step) * step;
      return Number(snapped.toFixed(Math.min(decimals, 6)));
    }
    return Number(val.toFixed(4));
  };

  const measured = measureCssLength(
    trimmed,
    targetUnit,
    rootFontSize,
    context.doc,
    context.win,
    context.el,
  );
  if (measured !== null && Number.isFinite(measured)) {
    return snapToStep(measured);
  }

  // Non-layout fallback for clamp(min, preferred, max)
  if (/^clamp\(/i.test(trimmed) && trimmed.endsWith(')')) {
    const args = splitTopLevelArgs(trimmed.slice(6, -1));
    if (args.length === 3) {
      const lo = toControlNumber(args[0], targetUnit, rootFontSize);
      const hi = toControlNumber(args[2], targetUnit, rootFontSize);
      if (lo !== null && hi !== null) return snapToStep((lo + hi) / 2);
      return lo ?? hi;
    }
  }
  return null;
}

/**
 * Convert a single sRGB channel `[0, 1]` to linear-light sRGB.
 *
 * @param {number} c
 * @returns {number}
 */
function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/**
 * Convert a single linear-light sRGB channel to gamma-encoded sRGB `[0, 1]`.
 *
 * @param {number} c
 * @returns {number}
 */
function linearToSrgb(c) {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

/**
 * Convert a hex color (`#rgb`, `#rrggbb`, `#rgba`, or `#rrggbbaa`) to a clean
 * CSS `oklch(L% C H)` string using sRGB → linear RGB → OKLab → OKLCH.
 * Achromatic grays cleanly emit chroma `0` and hue `0`.
 *
 * @param {string} hex
 * @returns {string | null}
 */
export function hexToOklch(hex) {
  if (typeof hex !== 'string') return null;
  const trimmed = hex.trim();
  if (!SAFE_COLOR_HEX_RE.test(trimmed)) return null;

  let digits = trimmed.slice(1);
  if (digits.length === 3 || digits.length === 4) {
    digits = `${digits[0]}${digits[0]}${digits[1]}${digits[1]}${digits[2]}${digits[2]}`;
  } else {
    digits = digits.slice(0, 6);
  }

  const r = Number.parseInt(digits.slice(0, 2), 16) / 255;
  const g = Number.parseInt(digits.slice(2, 4), 16) / 255;
  const b = Number.parseInt(digits.slice(4, 6), 16) / 255;

  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
  const bOk = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;

  const C = Math.hypot(a, bOk);
  const lPct = Number((Math.max(0, Math.min(1, L)) * 100).toFixed(1));

  if (C < 0.0005) {
    return `oklch(${lPct}% 0 0)`;
  }

  let H = (Math.atan2(bOk, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  const cVal = Number(C.toFixed(3));
  const hVal = H >= 359.95 ? 0 : Number(H.toFixed(1));

  return `oklch(${lPct}% ${cVal} ${hVal})`;
}

/**
 * Parse a CSS `oklch(L% C H)` or `oklch(L C H)` string (with optional `/ alpha`
 * and angle units) and convert it to a `#rrggbb` hex string via OKLCH → OKLab →
 * linear RGB → sRGB. Returns `null` if the input is not a valid `oklch(...)`.
 *
 * @param {string} str
 * @returns {string | null}
 */
export function oklchToHex(str) {
  if (typeof str !== 'string') return null;
  const trimmed = str.trim();
  const match = trimmed.match(
    /^oklch\(\s*(none|-?(?:\d+(?:\.\d+)?|\.\d+)%?)\s+(none|-?(?:\d+(?:\.\d+)?|\.\d+)%?)\s+(none|-?(?:\d+(?:\.\d+)?|\.\d+)(?:deg|rad|grad|turn)?)(?:\s*\/\s*(?:none|-?(?:\d+(?:\.\d+)?|\.\d+)%?))?\s*\)$/i,
  );
  if (!match) return null;

  const [, rawL, rawC, rawH] = match;

  let L = 0;
  if (rawL.toLowerCase() !== 'none') {
    const num = Number.parseFloat(rawL);
    if (!Number.isFinite(num)) return null;
    L = rawL.endsWith('%') ? num / 100 : num;
  }

  let C = 0;
  if (rawC.toLowerCase() !== 'none') {
    const num = Number.parseFloat(rawC);
    if (!Number.isFinite(num)) return null;
    C = rawC.endsWith('%') ? (num / 100) * 0.4 : num;
  }
  C = Math.max(0, C);

  let hRad = 0;
  if (rawH.toLowerCase() !== 'none') {
    const hMatch = rawH.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(deg|rad|grad|turn)?$/i);
    if (!hMatch) return null;
    const num = Number.parseFloat(hMatch[1]);
    if (!Number.isFinite(num)) return null;
    const unit = (hMatch[2] || 'deg').toLowerCase();
    if (unit === 'rad') hRad = num;
    else if (unit === 'grad') hRad = (num * Math.PI) / 200;
    else if (unit === 'turn') hRad = num * 2 * Math.PI;
    else hRad = (num * Math.PI) / 180;
  }

  const a = C * Math.cos(hRad);
  const bOk = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * bOk;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * bOk;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * bOk;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;

  const toHexByte = (/** @type {number} */ lin) =>
    Math.round(linearToSrgb(lin) * 255)
      .toString(16)
      .padStart(2, '0');

  return `#${toHexByte(lr)}${toHexByte(lg)}${toHexByte(lb)}`;
}

/**
 * Convert a parsed `rgb(...)`, `color(srgb ...)`, `#hex`, or `oklch(...)`
 * color string directly to `#rrggbb` without layout or canvas dependencies.
 *
 * @param {string} trimmed
 * @returns {string | null}
 */
function parseDirectHexColor(trimmed) {
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }

  const fromOklch = oklchToHex(trimmed);
  if (fromOklch) return fromOklch;

  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)/i);
  if (rgbMatch) {
    const toHex = (/** @type {string} */ n) =>
      Math.max(0, Math.min(255, Math.round(Number.parseFloat(n))))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
  }

  const srgbMatch = trimmed.match(
    /^color\(\s*srgb\s+(-?(?:\d+(?:\.\d+)?|\.\d+))\s+(-?(?:\d+(?:\.\d+)?|\.\d+))\s+(-?(?:\d+(?:\.\d+)?|\.\d+))/i,
  );
  if (srgbMatch) {
    const toHex = (/** @type {string} */ n) =>
      Math.max(0, Math.min(255, Math.round(Number.parseFloat(n) * 255)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(srgbMatch[1])}${toHex(srgbMatch[2])}${toHex(srgbMatch[3])}`;
  }

  return null;
}

/**
 * Convert any CSS color value to `#rrggbb` for `<input type="color">`.
 *
 * @param {string} value
 * @param {Document} doc
 * @param {Window | null} [win]
 * @param {HTMLElement | null} [hostEl]
 * @returns {string}
 */
function toHexColor(value, doc, win = null, hostEl = null) {
  const trimmed = String(value || '').trim();
  const direct = parseDirectHexColor(trimmed);
  if (direct) return direct;

  // Probe via browser CSS engine for light-dark(), relative oklch(from ...), named colors, etc.
  if (trimmed && win && typeof win.getComputedStyle === 'function' && doc && typeof doc.createElement === 'function') {
    const container =
      (hostEl && hostEl !== doc.documentElement ? hostEl : doc.body) ?? doc.documentElement;
    if (container) {
      const probe = doc.createElement('span');
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;';
      probe.style.color = trimmed;
      try {
        container.appendChild(probe);
        const resolved = win.getComputedStyle(probe).color?.trim() ?? '';
        if (resolved && resolved !== trimmed) {
          const parsed = parseDirectHexColor(resolved);
          if (parsed) return parsed;
        }
      } catch {
        // Fall through to canvas fallback.
      } finally {
        probe.remove();
      }
    }
  }

  try {
    const canvas = doc.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#000000';
      ctx.fillStyle = trimmed;
      ctx.fillRect(0, 0, 1, 1);
      const data = ctx.getImageData(0, 0, 1, 1).data;
      const hex = (/** @type {number} */ c) => c.toString(16).padStart(2, '0');
      return `#${hex(data[0])}${hex(data[1])}${hex(data[2])}`;
    }
  } catch {
    // Headless/non-canvas environment; use neutral fallback.
  }

  return '#3b82f6';
}

/**
 * Return build-time inlined metadata (`esbuild` define `__VB_TUNE_META__`)
 * or runtime `globalThis.__VB_TUNE_META__` when present.
 *
 * @returns {TuneMeta | null}
 */
function getInlinedMeta() {
  // When bundled into dist/cdn/vanilla-breeze-tune.js, esbuild defines __VB_TUNE_META__
  // @ts-ignore — optional build-time define injected when bundling vanilla-breeze-tune.js
  const inlinedMeta = typeof __VB_TUNE_META__ !== 'undefined' ? __VB_TUNE_META__ : null;
  if (inlinedMeta && typeof inlinedMeta === 'object') {
    return /** @type {TuneMeta} */ (inlinedMeta);
  }
  const globalMeta = /** @type {{ __VB_TUNE_META__?: unknown }} */ (globalThis).__VB_TUNE_META__;
  if (globalMeta && typeof globalMeta === 'object') {
    return /** @type {TuneMeta} */ (globalMeta);
  }
  return null;
}

/**
 * Load `vb-tune-meta.json` — preferring build-time inlined `__VB_TUNE_META__`
 * with zero network fetches, falling back to `fetch()` relative to `import.meta.url`.
 *
 * @returns {Promise<TuneMeta>}
 */
async function loadTuneMeta() {
  const inlined = getInlinedMeta();
  if (inlined) return inlined;

  if (typeof fetch !== 'function') {
    return { globalAttrs: {}, elementAttrs: {}, tokens: {} };
  }
  try {
    const url = new URL('./vb-tune-meta.json', import.meta.url);
    const response = await fetch(url);
    if (!response.ok) return { globalAttrs: {}, elementAttrs: {}, tokens: {} };
    const data = await response.json();
    if (data && typeof data === 'object') return data;
  } catch {
    // Graceful fallback when metadata file is unreachable.
  }
  return { globalAttrs: {}, elementAttrs: {}, tokens: {} };
}

/**
 * Shadow DOM stylesheet — completely isolated from `:root` tokens so live
 * tuning `--size-unit`, `--radius-m`, or `--hue-primary` never affects the panel.
 */
const PANEL_STYLES = `
:host {
  all: initial;
  position: fixed;
  z-index: 2147483647;
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 13px;
  line-height: 1.4;
  color: #f4f4f5;
  box-sizing: border-box;
}
:host([data-position="bottom-right"]), :host(:not([data-position])) { right: 16px; bottom: 16px; }
:host([data-position="top-right"]) { right: 16px; top: 16px; }
:host([data-position="bottom-left"]) { left: 16px; bottom: 16px; }
:host([data-position="top-left"]) { left: 16px; top: 16px; }
*, *::before, *::after { box-sizing: border-box; }

.panel {
  width: 340px;
  max-width: calc(100vw - 32px);
  max-height: calc(100vh - 32px);
  display: flex;
  flex-direction: column;
  background: #18181b;
  color: #f4f4f5;
  border: 1px solid #3f3f46;
  border-radius: 10px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  overflow: hidden;
}
.panel[data-collapsed="true"] {
  width: auto;
}
@media (max-width: 480px) {
  .panel {
    max-height: 60dvh;
  }
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  background: #27272a;
  border-bottom: 1px solid #3f3f46;
}
.panel[data-collapsed="true"] .header {
  border-bottom: 0;
}
.title-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.title {
  font-weight: 600;
  font-size: 13px;
  letter-spacing: 0.01em;
  color: #fafafa;
}
.badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: #3f3f46;
  color: #d4d4d8;
  white-space: nowrap;
}
.badge[data-active="true"] {
  background: #2563eb;
  color: #ffffff;
}
.body {
  overflow-y: auto;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.body[hidden] {
  display: none;
}
.section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.section-title {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #a1a1aa;
}
.row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #202024;
  border: 1px solid #2e2e34;
}
.row[data-changed="true"] {
  border-color: #3b82f6;
}
.row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.row-label {
  flex: 1 1 auto;
  min-width: 72px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  color: #e4e4e7;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row-selector {
  color: #93c5fd;
  margin-right: 4px;
}
.row-meta {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  max-width: 58%;
  min-width: 0;
}
.row-value {
  flex: 1 1 auto;
  min-width: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: #a1a1aa;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
button.row-reset {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border-radius: 4px;
  border: 1px solid #3f3f46;
  background: transparent;
  color: #a1a1aa;
  font-size: 12px;
  line-height: 1;
}
button.row-reset:hover {
  background: #3f3f46;
  color: #fafafa;
}
button.row-reset[hidden] {
  display: none;
}
button.color-format-btn {
  padding: 3px 7px;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  background: #27272a;
  border-color: #3f3f46;
  color: #d4d4d8;
}
button.color-format-btn:hover {
  background: #3f3f46;
  color: #fafafa;
}
.row-control {
  display: flex;
  align-items: center;
  gap: 8px;
}
.row-warn {
  font-size: 11px;
  color: #fbbf24;
}
input[type="range"] {
  flex: 1;
  min-width: 0;
  accent-color: #3b82f6;
  cursor: pointer;
}
input[type="number"],
input[type="text"],
select {
  background: #18181b;
  color: #f4f4f5;
  border: 1px solid #3f3f46;
  border-radius: 5px;
  padding: 3px 6px;
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
input[type="number"] {
  width: 72px;
}
input[type="text"],
select {
  width: 100%;
}
input[type="color"] {
  width: 36px;
  height: 26px;
  padding: 1px;
  border: 1px solid #3f3f46;
  border-radius: 5px;
  background: #18181b;
  cursor: pointer;
}
input[type="checkbox"] {
  width: 16px;
  height: 16px;
  accent-color: #3b82f6;
  cursor: pointer;
}
.checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #d4d4d8;
  cursor: pointer;
}
details.preview {
  border-top: 1px solid #2e2e34;
  padding-top: 8px;
}
details.preview summary {
  cursor: pointer;
  font-size: 11px;
  font-weight: 600;
  color: #a1a1aa;
  user-select: none;
}
pre.json {
  margin: 6px 0 0;
  padding: 8px;
  max-height: 150px;
  overflow: auto;
  background: #09090b;
  border: 1px solid #27272a;
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: #d4d4d8;
  white-space: pre-wrap;
  word-break: break-word;
}
.actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  background: #27272a;
  border-top: 1px solid #3f3f46;
}
.actions[hidden] {
  display: none;
}
.actions-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.format-toggle {
  display: inline-flex;
  border: 1px solid #52525b;
  border-radius: 6px;
  overflow: hidden;
  background: #18181b;
}
.format-toggle button {
  border: 0;
  border-radius: 0;
  padding: 4px 8px;
  font-size: 11px;
  font-weight: 600;
  background: transparent;
  color: #a1a1aa;
}
.format-toggle button + button {
  border-left: 1px solid #3f3f46;
}
.format-toggle button:hover {
  background: #27272a;
  color: #fafafa;
}
.format-toggle button[aria-pressed="true"] {
  background: #3f3f46;
  color: #ffffff;
}
button {
  appearance: none;
  border: 1px solid #52525b;
  background: #3f3f46;
  color: #fafafa;
  border-radius: 6px;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  line-height: 1.2;
}
button:hover {
  background: #52525b;
}
button.primary {
  background: #2563eb;
  border-color: #3b82f6;
  color: #ffffff;
}
button.primary:hover {
  background: #1d4ed8;
}
button.icon-btn {
  padding: 3px 8px;
  font-size: 11px;
}
`;

/**
 * Set the selected option on a `<select>` in a way that works across both
 * real browsers and lightweight DOM implementations (e.g. linkedom).
 *
 * @param {HTMLSelectElement} select
 * @param {string} value
 */
function setSelectValue(select, value) {
  const options = Array.from(select.querySelectorAll('option'));
  /** @type {HTMLOptionElement | null} */
  let match = null;
  for (const opt of options) {
    if (opt.value === value) {
      match = opt;
    } else {
      opt.removeAttribute('selected');
    }
  }
  if (match) {
    match.setAttribute('selected', '');
    match.selected = true;
    try {
      select.value = value;
    } catch {
      // Some lightweight DOM shims expose select.value as getter-only.
    }
  }
}

/**
 * Read the selected option value on a `<select>` across real browsers and
 * lightweight DOM implementations (e.g. linkedom).
 *
 * @param {HTMLSelectElement} select
 * @returns {string}
 */
function getSelectValue(select) {
  if (typeof select.value === 'string' && select.value !== '') return select.value;
  const selected = Array.from(select.querySelectorAll('option')).find(
    (opt) => opt.selected || opt.hasAttribute('selected'),
  );
  return selected ? selected.value : String(select.value ?? '');
}

/**
 * Resolve target elements for a token selector.
 *
 * @param {Document} doc
 * @param {string} selector
 * @returns {HTMLElement[]}
 */
function queryTokenTargets(doc, selector) {
  if (!selector || selector === ':root') {
    return doc.documentElement ? [doc.documentElement] : [];
  }
  try {
    return /** @type {HTMLElement[]} */ (Array.from(doc.querySelectorAll(selector)));
  } catch {
    return [];
  }
}

/**
 * Resolve target elements for an attribute selector.
 *
 * @param {Document} doc
 * @param {string} selector
 * @returns {Element[]}
 */
function queryAttrTargets(doc, selector) {
  if (selector === ':root') {
    return doc.documentElement ? [doc.documentElement] : [];
  }
  try {
    return Array.from(doc.querySelectorAll(selector));
  } catch {
    return [];
  }
}

/**
 * Define and return the `<vb-tune-panel>` custom element constructor when
 * running in a DOM environment with `HTMLElement`.
 *
 * @returns {typeof HTMLElement | null}
 */
function ensurePanelElement() {
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') {
    return null;
  }

  const existing = customElements.get('vb-tune-panel');
  if (existing) return existing;

  class VbTunePanel extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      /** @type {TokenState[]} */
      this._tokenStates = [];
      /** @type {AttrState[]} */
      this._attrStates = [];
      this._collapsed = false;
      /** @type {Document | null} */
      this._doc = null;
      /** @type {Window | null} */
      this._win = null;
      /** @type {HTMLSpanElement | null} */
      this._badgeEl = null;
      /** @type {HTMLPreElement | null} */
      this._jsonEl = null;
      /** @type {HTMLElement | null} */
      this._summaryEl = null;
      /** @type {HTMLButtonElement | null} */
      this._copyBtnEl = null;
      /** @type {HTMLButtonElement[]} */
      this._formatBtns = [];
      /** @type {'json' | 'css'} */
      this._copyFormat = 'json';
    }

    /**
     * Configure and render the live tuning panel.
     *
     * @param {{
     *   tokenSpecs: ParsedSpec[],
     *   attrSpecs: ParsedSpec[],
     *   meta: TuneMeta,
     *   propertyRules: Record<string, PropertyRuleInfo>,
     *   position: string,
     *   open: boolean,
     *   doc: Document,
     *   win: Window | null
     * }} config
     */
    configure(config) {
      this._doc = config.doc;
      this._win = config.win;
      this._collapsed = !config.open;
      this._copyFormat = 'json';
      this._summaryEl = null;
      this._copyBtnEl = null;
      this._formatBtns = [];

      const pos = VALID_POSITIONS.has(config.position) ? config.position : 'bottom-right';
      this.setAttribute('data-position', pos);

      const view = config.win;
      const rootFontSize =
        view && typeof view.getComputedStyle === 'function' && config.doc.documentElement
          ? Number.parseFloat(view.getComputedStyle(config.doc.documentElement).fontSize) || 16
          : 16;

      this._tokenStates = config.tokenSpecs.map((item) => {
        const spec = resolveTokenControl(item.name, config.meta, config.propertyRules);
        const els = queryTokenTargets(config.doc, item.selector);
        const targets = els.map((el) => ({
          el,
          originalInline: el.style ? el.style.getPropertyValue(item.name).trim() : '',
        }));

        const primaryEl = els[0] ?? config.doc.documentElement;
        const inlineVal = primaryEl?.style ? primaryEl.style.getPropertyValue(item.name).trim() : '';
        const computedVal =
          primaryEl && view && typeof view.getComputedStyle === 'function'
            ? view.getComputedStyle(primaryEl).getPropertyValue(item.name).trim()
            : '';
        const rawInitial = inlineVal || computedVal || spec.initialValue || '';
        let initialVal = rawInitial;

        if (spec.control === 'select' && initialVal) {
          initialVal = resolveSelectInitialValue(initialVal, spec.options ?? [], (varName) =>
            primaryEl && view && typeof view.getComputedStyle === 'function'
              ? view.getComputedStyle(primaryEl).getPropertyValue(varName).trim()
              : '',
          );
        } else if ((spec.control === 'range' || spec.control === 'number') && initialVal) {
          const parsedInit = parseNumeric(initialVal);
          if (parsedInit) {
            const unit = spec.unit ?? '';
            const converted = toControlNumber(initialVal, unit, rootFontSize);
            if (converted !== null) {
              initialVal = formatNumberWithUnit(converted, spec.step ?? 1, unit);
            }
          }
        }

        return {
          selector: item.selector,
          name: item.name,
          spec,
          from: initialVal,
          to: initialVal,
          targets,
        };
      });

      this._attrStates = config.attrSpecs.map((item) => {
        const els = queryAttrTargets(config.doc, item.selector);
        const firstTag = els[0]?.tagName?.toLowerCase() ?? '';
        const spec = resolveAttrControl(firstTag, item.name, config.meta);
        const targets = els.map((el) => ({
          el,
          originalValue: el.getAttribute(item.name),
        }));

        const initial =
          spec.control === 'checkbox'
            ? Boolean(els[0]?.hasAttribute(item.name))
            : (els[0]?.getAttribute(item.name) ?? null);

        return {
          selector: item.selector,
          name: item.name,
          spec,
          from: initial,
          to: initial,
          targets,
        };
      });

      this._render(rootFontSize);
      this._syncState();
    }

    /**
     * Compute the current validated patch JSON.
     *
     * @returns {TunePatch}
     */
    getPatch() {
      return buildPatch({
        tokens: this._tokenStates.map((s) => ({
          selector: s.selector,
          name: s.name,
          from: s.from,
          to: s.to,
          spec: s.spec,
        })),
        attrs: this._attrStates.map((s) => ({
          selector: s.selector,
          name: s.name,
          from: s.from,
          to: s.to,
          spec: s.spec,
        })),
      });
    }

    /**
     * Restore a single tracked token back to its initial state.
     *
     * @param {TokenState} state
     */
    _resetTokenState(state) {
      state.to = state.from;
      for (const target of state.targets) {
        if (!target.el.style) continue;
        if (target.originalInline) {
          target.el.style.setProperty(state.name, target.originalInline);
        } else {
          target.el.style.removeProperty(state.name);
        }
      }
      state.updateUi?.();
    }

    /**
     * Restore a single tracked attribute back to its initial state.
     *
     * @param {AttrState} state
     */
    _resetAttrState(state) {
      state.to = state.from;
      for (const target of state.targets) {
        if (target.originalValue === null) {
          target.el.removeAttribute(state.name);
        } else {
          target.el.setAttribute(state.name, target.originalValue);
        }
      }
      state.updateUi?.();
    }

    /**
     * Restore every modified token and attribute to its exact initial state.
     */
    reset() {
      for (const state of this._tokenStates) {
        this._resetTokenState(state);
      }

      for (const state of this._attrStates) {
        this._resetAttrState(state);
      }

      this._syncState();
    }

    /**
     * Switch the preview & copy output format between `'json'` and `'css'`.
     *
     * @param {'json' | 'css'} format
     */
    _setCopyFormat(format) {
      this._copyFormat = format === 'css' ? 'css' : 'json';
      const isCss = this._copyFormat === 'css';
      for (const btn of this._formatBtns ?? []) {
        const active = btn.dataset.format === this._copyFormat;
        btn.setAttribute('aria-pressed', String(active));
      }
      if (this._summaryEl) {
        this._summaryEl.textContent = isCss ? 'Patch CSS' : 'Patch JSON';
      }
      if (this._copyBtnEl) {
        this._copyBtnEl.textContent = isCss ? 'Copy CSS' : 'Copy JSON';
      }
      this._syncState();
    }

    /**
     * Build Shadow DOM controls for tokens and attributes.
     *
     * @param {number} rootFontSize
     */
    _render(rootFontSize) {
      const root = this.shadowRoot;
      const doc = this._doc ?? document;
      if (!root) return;
      root.innerHTML = '';

      const style = doc.createElement('style');
      style.textContent = PANEL_STYLES;
      root.appendChild(style);

      const panel = doc.createElement('section');
      panel.className = 'panel';
      panel.setAttribute('aria-label', 'Vanilla Breeze Live Tuner');
      panel.dataset.collapsed = String(this._collapsed);

      const header = doc.createElement('header');
      header.className = 'header';

      const titleGroup = doc.createElement('div');
      titleGroup.className = 'title-group';
      const title = doc.createElement('span');
      title.className = 'title';
      title.textContent = 'vb-tune';
      const badge = doc.createElement('span');
      badge.className = 'badge';
      badge.textContent = '0 changes';
      titleGroup.append(title, badge);

      const toggleBtn = doc.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'icon-btn';
      toggleBtn.textContent = this._collapsed ? 'Expand' : 'Collapse';
      toggleBtn.setAttribute('aria-expanded', String(!this._collapsed));

      header.append(titleGroup, toggleBtn);

      const body = doc.createElement('div');
      body.className = 'body';
      body.hidden = this._collapsed;

      if (this._tokenStates.length > 0) {
        const sec = doc.createElement('div');
        sec.className = 'section';
        const heading = doc.createElement('h2');
        heading.className = 'section-title';
        heading.textContent = 'Tokens';
        sec.appendChild(heading);

        for (const state of this._tokenStates) {
          sec.appendChild(this._createTokenRow(doc, state, rootFontSize));
        }
        body.appendChild(sec);
      }

      if (this._attrStates.length > 0) {
        const sec = doc.createElement('div');
        sec.className = 'section';
        const heading = doc.createElement('h2');
        heading.className = 'section-title';
        heading.textContent = 'Attributes';
        sec.appendChild(heading);

        for (const state of this._attrStates) {
          sec.appendChild(this._createAttrRow(doc, state));
        }
        body.appendChild(sec);
      }

      const preview = doc.createElement('details');
      preview.className = 'preview';
      const summary = doc.createElement('summary');
      summary.textContent = 'Patch JSON';
      const pre = doc.createElement('pre');
      pre.className = 'json';
      preview.append(summary, pre);
      body.appendChild(preview);

      const actions = doc.createElement('footer');
      actions.className = 'actions';
      actions.hidden = this._collapsed;

      const resetBtn = doc.createElement('button');
      resetBtn.type = 'button';
      resetBtn.textContent = 'Reset';
      resetBtn.addEventListener('click', () => this.reset());

      const actionsRight = doc.createElement('div');
      actionsRight.className = 'actions-right';

      const formatToggle = doc.createElement('div');
      formatToggle.className = 'format-toggle';
      formatToggle.setAttribute('role', 'group');
      formatToggle.setAttribute('aria-label', 'Output format');

      const jsonFmtBtn = doc.createElement('button');
      jsonFmtBtn.type = 'button';
      jsonFmtBtn.dataset.format = 'json';
      jsonFmtBtn.textContent = 'JSON';
      jsonFmtBtn.setAttribute('aria-pressed', String(this._copyFormat === 'json'));
      jsonFmtBtn.addEventListener('click', () => this._setCopyFormat('json'));

      const cssFmtBtn = doc.createElement('button');
      cssFmtBtn.type = 'button';
      cssFmtBtn.dataset.format = 'css';
      cssFmtBtn.textContent = 'CSS';
      cssFmtBtn.setAttribute('aria-pressed', String(this._copyFormat === 'css'));
      cssFmtBtn.addEventListener('click', () => this._setCopyFormat('css'));

      formatToggle.append(jsonFmtBtn, cssFmtBtn);

      const copyBtn = doc.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'primary';
      copyBtn.textContent = this._copyFormat === 'css' ? 'Copy CSS' : 'Copy JSON';
      copyBtn.addEventListener('click', () => {
        void this._copyPatch(copyBtn);
      });

      actionsRight.append(formatToggle, copyBtn);
      actions.append(resetBtn, actionsRight);

      toggleBtn.addEventListener('click', () => {
        this._collapsed = !this._collapsed;
        panel.dataset.collapsed = String(this._collapsed);
        body.hidden = this._collapsed;
        actions.hidden = this._collapsed;
        toggleBtn.textContent = this._collapsed ? 'Expand' : 'Collapse';
        toggleBtn.setAttribute('aria-expanded', String(!this._collapsed));
      });

      panel.append(header, body, actions);
      root.appendChild(panel);

      this._badgeEl = badge;
      this._jsonEl = pre;
      this._summaryEl = summary;
      this._copyBtnEl = copyBtn;
      this._formatBtns = [jsonFmtBtn, cssFmtBtn];
    }

    /**
     * Render a single token control row.
     *
     * @param {Document} doc
     * @param {TokenState} state
     * @param {number} rootFontSize
     * @returns {HTMLElement}
     */
    _createTokenRow(doc, state, rootFontSize) {
      const row = doc.createElement('div');
      row.className = 'row';

      const head = doc.createElement('div');
      head.className = 'row-head';
      const label = doc.createElement('span');
      label.className = 'row-label';
      if (state.selector !== ':root') {
        const sel = doc.createElement('span');
        sel.className = 'row-selector';
        sel.textContent = `${state.selector}`;
        label.appendChild(sel);
      }
      label.appendChild(doc.createTextNode(state.name));

      const readout = doc.createElement('span');
      readout.className = 'row-value';
      readout.textContent = state.to || '(unset)';
      readout.title = state.to || '(unset)';

      const rowResetBtn = doc.createElement('button');
      rowResetBtn.type = 'button';
      rowResetBtn.className = 'row-reset';
      rowResetBtn.textContent = '↺';
      rowResetBtn.title = 'Reset to initial value';
      rowResetBtn.setAttribute(
        'aria-label',
        state.selector !== ':root' ? `Reset ${state.selector} ${state.name}` : `Reset ${state.name}`,
      );
      rowResetBtn.hidden = true;
      rowResetBtn.disabled = true;
      rowResetBtn.addEventListener('click', () => {
        this._resetTokenState(state);
        this._syncState();
      });

      const metaGroup = doc.createElement('div');
      metaGroup.className = 'row-meta';
      metaGroup.append(readout, rowResetBtn);
      head.append(label, metaGroup);

      const syncChanged = () => {
        const changed = state.to !== state.from;
        row.dataset.changed = String(changed);
        rowResetBtn.hidden = !changed;
        rowResetBtn.disabled = !changed;
      };

      const controlWrap = doc.createElement('div');
      controlWrap.className = 'row-control';

      const applyToken = (/** @type {string} */ nextValue) => {
        state.to = nextValue;
        for (const target of state.targets) {
          if (!target.el.style) continue;
          if (nextValue === state.from && !target.originalInline) {
            target.el.style.removeProperty(state.name);
          } else {
            target.el.style.setProperty(state.name, nextValue);
          }
        }
        readout.textContent = nextValue || '(unset)';
        readout.title = nextValue || '(unset)';
        syncChanged();
        this._syncState();
      };

      const { spec } = state;

      if (spec.control === 'range' || spec.control === 'number') {
        const min = spec.min ?? 0;
        const max = spec.max ?? 100;
        const step = spec.step ?? 1;
        const unit = spec.unit ?? '';
        const measureCtx = { doc, win: this._win, el: state.targets[0]?.el, step };
        const startNum = resolveControlNumber(state.to, unit, rootFontSize, measureCtx) ?? min;

        const range = doc.createElement('input');
        range.type = 'range';
        range.min = String(min);
        range.max = String(max);
        range.step = String(step);
        range.value = String(Math.max(min, Math.min(max, startNum)));
        range.setAttribute('aria-label', state.name);

        const numInput = doc.createElement('input');
        numInput.type = 'number';
        numInput.min = String(min);
        numInput.max = String(max);
        numInput.step = String(step);
        numInput.value = String(startNum);
        numInput.setAttribute('aria-label', `${state.name} value`);

        range.addEventListener('input', () => {
          const val = Number.parseFloat(range.value);
          if (!Number.isFinite(val)) return;
          numInput.value = String(val);
          applyToken(formatNumberWithUnit(val, step, unit));
        });

        numInput.addEventListener('input', () => {
          const val = Number.parseFloat(numInput.value);
          if (!Number.isFinite(val)) return;
          const clamped = Math.max(min, Math.min(max, val));
          range.value = String(clamped);
          applyToken(formatNumberWithUnit(clamped, step, unit));
        });

        state.updateUi = () => {
          const n = resolveControlNumber(state.to, unit, rootFontSize, measureCtx) ?? min;
          range.value = String(Math.max(min, Math.min(max, n)));
          numInput.value = String(n);
          readout.textContent = state.to || '(unset)';
          readout.title = state.to || '(unset)';
          syncChanged();
        };

        if (spec.control === 'range') controlWrap.append(range, numInput);
        else controlWrap.append(numInput);
      } else if (spec.control === 'select') {
        const select = doc.createElement('select');
        select.setAttribute('aria-label', state.name);
        const options = spec.options ?? [];

        const hasInitial = options.some((opt) => opt.value === state.to);
        if (!hasInitial) {
          const currentOpt = doc.createElement('option');
          currentOpt.value = state.to;
          currentOpt.textContent = state.to ? `Current (${state.to})` : '(default)';
          select.appendChild(currentOpt);
        }

        for (const opt of options) {
          const el = doc.createElement('option');
          el.value = opt.value;
          el.textContent = opt.label;
          select.appendChild(el);
        }
        setSelectValue(select, state.to);

        select.addEventListener('change', () => {
          applyToken(getSelectValue(select));
        });

        state.updateUi = () => {
          setSelectValue(select, state.to);
          readout.textContent = state.to || '(unset)';
          readout.title = state.to || '(unset)';
          syncChanged();
        };

        controlWrap.append(select);
      } else if (spec.control === 'color') {
        /** @type {'oklch' | 'hex'} */
        const initialFormat = SAFE_COLOR_HEX_RE.test(state.from.trim()) ? 'hex' : 'oklch';
        /** @type {'oklch' | 'hex'} */
        let colorFormat = initialFormat;

        const colorInput = doc.createElement('input');
        colorInput.type = 'color';
        colorInput.value = toHexColor(state.to, doc, this._win, state.targets[0]?.el ?? null);
        colorInput.setAttribute('aria-label', state.name);

        const formatBtn = doc.createElement('button');
        formatBtn.type = 'button';
        formatBtn.className = 'color-format-btn';
        formatBtn.dataset.format = colorFormat;
        formatBtn.textContent = colorFormat === 'oklch' ? 'OKLCH' : 'Hex';
        formatBtn.title = 'Switch between OKLCH and Hex output';
        formatBtn.setAttribute('aria-label', `Color format for ${state.name}`);

        const formatColor = (/** @type {string} */ hex) =>
          colorFormat === 'oklch' ? (hexToOklch(hex) ?? hex.toLowerCase()) : hex.toLowerCase();

        colorInput.addEventListener('input', () => {
          applyToken(formatColor(colorInput.value));
        });

        formatBtn.addEventListener('click', () => {
          colorFormat = colorFormat === 'oklch' ? 'hex' : 'oklch';
          formatBtn.dataset.format = colorFormat;
          formatBtn.textContent = colorFormat === 'oklch' ? 'OKLCH' : 'Hex';
          if (state.to !== state.from) {
            const hex = toHexColor(colorInput.value || state.to, doc, this._win, state.targets[0]?.el ?? null);
            applyToken(formatColor(hex));
          }
        });

        state.updateUi = () => {
          colorFormat = initialFormat;
          formatBtn.dataset.format = colorFormat;
          formatBtn.textContent = colorFormat === 'oklch' ? 'OKLCH' : 'Hex';
          colorInput.value = toHexColor(state.to, doc, this._win, state.targets[0]?.el ?? null);
          readout.textContent = state.to || '(unset)';
          readout.title = state.to || '(unset)';
          syncChanged();
        };

        controlWrap.append(colorInput, formatBtn);
      } else {
        const textInput = doc.createElement('input');
        textInput.type = 'text';
        textInput.value = state.to;
        textInput.setAttribute('aria-label', state.name);

        textInput.addEventListener('change', () => {
          applyToken(textInput.value.trim());
        });

        state.updateUi = () => {
          textInput.value = state.to;
          readout.textContent = state.to || '(unset)';
          readout.title = state.to || '(unset)';
          syncChanged();
        };

        controlWrap.append(textInput);
      }

      row.append(head, controlWrap);
      if (state.targets.length === 0) {
        const warn = doc.createElement('span');
        warn.className = 'row-warn';
        warn.textContent = `No element matched "${state.selector}"`;
        row.appendChild(warn);
      }
      return row;
    }

    /**
     * Render a single attribute control row.
     *
     * @param {Document} doc
     * @param {AttrState} state
     * @returns {HTMLElement}
     */
    _createAttrRow(doc, state) {
      const row = doc.createElement('div');
      row.className = 'row';

      const head = doc.createElement('div');
      head.className = 'row-head';
      const label = doc.createElement('span');
      label.className = 'row-label';
      const sel = doc.createElement('span');
      sel.className = 'row-selector';
      sel.textContent = state.selector;
      label.append(sel, doc.createTextNode(state.name));

      const readout = doc.createElement('span');
      readout.className = 'row-value';
      const formatAttr = (/** @type {string | boolean | null} */ v) =>
        v === null ? '(unset)' : typeof v === 'boolean' ? String(v) : v === '' ? '(bare)' : v;
      readout.textContent = formatAttr(state.to);

      const rowResetBtn = doc.createElement('button');
      rowResetBtn.type = 'button';
      rowResetBtn.className = 'row-reset';
      rowResetBtn.textContent = '↺';
      rowResetBtn.title = 'Reset to initial value';
      rowResetBtn.setAttribute('aria-label', `Reset ${state.selector} ${state.name}`);
      rowResetBtn.hidden = true;
      rowResetBtn.disabled = true;
      rowResetBtn.addEventListener('click', () => {
        this._resetAttrState(state);
        this._syncState();
      });

      const metaGroup = doc.createElement('div');
      metaGroup.className = 'row-meta';
      metaGroup.append(readout, rowResetBtn);
      head.append(label, metaGroup);

      const syncChanged = () => {
        const changed = state.to !== state.from;
        row.dataset.changed = String(changed);
        rowResetBtn.hidden = !changed;
        rowResetBtn.disabled = !changed;
      };

      const controlWrap = doc.createElement('div');
      controlWrap.className = 'row-control';

      const applyAttr = (/** @type {string | boolean | null} */ nextVal) => {
        state.to = nextVal;
        for (const target of state.targets) {
          if (state.spec.control === 'checkbox') {
            if (nextVal) target.el.setAttribute(state.name, '');
            else target.el.removeAttribute(state.name);
          } else if (nextVal === null) {
            target.el.removeAttribute(state.name);
          } else {
            target.el.setAttribute(state.name, String(nextVal));
          }
        }
        readout.textContent = formatAttr(nextVal);
        syncChanged();
        this._syncState();
      };

      const { spec } = state;

      if (spec.control === 'select') {
        const select = doc.createElement('select');
        select.setAttribute('aria-label', `${state.selector} ${state.name}`);

        const unsetOpt = doc.createElement('option');
        unsetOpt.value = UNSET_SENTINEL;
        unsetOpt.textContent = '(unset)';
        select.appendChild(unsetOpt);

        if (spec.omit) {
          const bareOpt = doc.createElement('option');
          bareOpt.value = BARE_SENTINEL;
          bareOpt.textContent = '(present / default)';
          select.appendChild(bareOpt);
        }

        for (const opt of spec.options ?? []) {
          const el = doc.createElement('option');
          el.value = opt;
          el.textContent = opt;
          select.appendChild(el);
        }

        const encodeValue = (/** @type {string | boolean | null} */ v) =>
          v === null ? UNSET_SENTINEL : v === '' && spec.omit ? BARE_SENTINEL : String(v);
        setSelectValue(select, encodeValue(state.to));

        select.addEventListener('change', () => {
          const val = getSelectValue(select);
          if (val === UNSET_SENTINEL) applyAttr(null);
          else if (val === BARE_SENTINEL) applyAttr('');
          else applyAttr(val);
        });

        state.updateUi = () => {
          setSelectValue(select, encodeValue(state.to));
          readout.textContent = formatAttr(state.to);
          syncChanged();
        };

        controlWrap.append(select);
      } else if (spec.control === 'checkbox') {
        const wrap = doc.createElement('label');
        wrap.className = 'checkbox-label';
        const checkbox = doc.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = Boolean(state.to);
        checkbox.setAttribute('aria-label', `${state.selector} ${state.name}`);

        checkbox.addEventListener('change', () => {
          applyAttr(checkbox.checked);
        });

        state.updateUi = () => {
          checkbox.checked = Boolean(state.to);
          readout.textContent = formatAttr(state.to);
          syncChanged();
        };

        wrap.append(checkbox, doc.createTextNode('Enabled'));
        controlWrap.append(wrap);
      } else {
        const textInput = doc.createElement('input');
        textInput.type = 'text';
        textInput.placeholder = '(unset)';
        textInput.value = typeof state.to === 'string' ? state.to : '';
        textInput.setAttribute('aria-label', `${state.selector} ${state.name}`);

        textInput.addEventListener('change', () => {
          const trimmed = textInput.value.trim();
          applyAttr(trimmed ? trimmed : null);
        });

        state.updateUi = () => {
          textInput.value = typeof state.to === 'string' ? state.to : '';
          readout.textContent = formatAttr(state.to);
          syncChanged();
        };

        controlWrap.append(textInput);
      }

      row.append(head, controlWrap);
      if (state.targets.length === 0) {
        const warn = doc.createElement('span');
        warn.className = 'row-warn';
        warn.textContent = `No element matched "${state.selector}"`;
        row.appendChild(warn);
      }
      return row;
    }

    /**
     * Synchronize the badge count, live preview (JSON or CSS), and `window.__vbTunePatch`.
     */
    _syncState() {
      const patch = this.getPatch();
      const count = patch.tokens.length + patch.attrs.length;
      if (this._badgeEl) {
        this._badgeEl.textContent = count === 1 ? '1 change' : `${count} changes`;
        this._badgeEl.dataset.active = String(count > 0);
      }
      if (this._jsonEl) {
        this._jsonEl.textContent =
          this._copyFormat === 'css' ? formatPatchCss(patch) : JSON.stringify(patch, null, 2);
      }
      if (this._win) {
        /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (this._win)).__vbTunePatch =
          patch;
      }
    }

    /**
     * Emit `vb-tune:apply`, update `window.__vbTunePatch`, and copy formatted
     * output (JSON or CSS) to the clipboard.
     *
     * @param {HTMLButtonElement} button
     * @returns {Promise<void>}
     */
    async _copyPatch(button) {
      const patch = this.getPatch();
      const text =
        this._copyFormat === 'css' ? formatPatchCss(patch) : JSON.stringify(patch, null, 2);

      if (this._win) {
        /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (this._win)).__vbTunePatch =
          patch;
      }

      this.dispatchEvent(
        new CustomEvent('vb-tune:apply', {
          bubbles: true,
          composed: true,
          detail: { patch },
        }),
      );

      let copied = false;
      try {
        const nav = this._win?.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);
        if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
          await nav.clipboard.writeText(text);
          copied = true;
        }
      } catch {
        copied = false;
      }

      button.textContent = copied ? 'Copied!' : 'Saved to __vbTunePatch';
      const timer = this._win?.setTimeout ?? setTimeout;
      timer(() => {
        button.textContent = this._copyFormat === 'css' ? 'Copy CSS' : 'Copy JSON';
      }, 1800);
    }
  }

  customElements.define('vb-tune-panel', VbTunePanel);
  return VbTunePanel;
}

/**
 * Locate the `<script>` tag that invoked `vb-tune`.
 *
 * @param {Document} doc
 * @returns {HTMLScriptElement | null}
 */
function findTuneScript(doc) {
  if (doc.currentScript && doc.currentScript.tagName?.toLowerCase() === 'script') {
    return /** @type {HTMLScriptElement} */ (doc.currentScript);
  }
  const scripts = Array.from(doc.querySelectorAll('script'));
  for (let i = scripts.length - 1; i >= 0; i--) {
    const script = scripts[i];
    const src = script.getAttribute('src') ?? '';
    if (TUNE_SCRIPT_SRC_RE.test(src)) {
      return script;
    }
  }
  return null;
}

/**
 * Initialize and mount the `<vb-tune-panel>` live tuning UI.
 *
 * @param {{
 *   script?: HTMLScriptElement | null,
 *   doc?: Document,
 *   win?: Window | null,
 *   tokens?: string,
 *   attrs?: string,
 *   position?: string,
 *   open?: boolean,
 *   meta?: TuneMeta,
 *   propertyRules?: Record<string, PropertyRuleInfo>
 * }} [options]
 * @returns {Promise<{
 *   panel: HTMLElement | null,
 *   getPatch: () => TunePatch,
 *   reset: () => void,
 *   destroy: () => void
 * }>}
 */
export async function initVbTune(options = {}) {
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
  const win = options.win !== undefined ? options.win : typeof window !== 'undefined' ? window : null;

  if (!doc) {
    const emptyPatch = { tokens: [], attrs: [] };
    return {
      panel: null,
      getPatch: () => emptyPatch,
      reset: () => {},
      destroy: () => {},
    };
  }

  const script = options.script !== undefined ? options.script : findTuneScript(doc);
  const rawTokens = options.tokens ?? script?.getAttribute('data-tokens') ?? '';
  const rawAttrs = options.attrs ?? script?.getAttribute('data-attrs') ?? '';
  const position = options.position ?? script?.getAttribute('data-position') ?? 'bottom-right';
  const open =
    options.open !== undefined
      ? Boolean(options.open)
      : script?.getAttribute('data-open') !== 'false';

  const tokenSpecs = parseSpec(rawTokens);
  const attrSpecs = parseAttrSpec(rawAttrs);
  const meta = options.meta ?? (await loadTuneMeta());

  if (doc.readyState === 'loading' && typeof doc.addEventListener === 'function') {
    await new Promise((resolveReady) => {
      doc.addEventListener('DOMContentLoaded', () => resolveReady(undefined), { once: true });
    });
  }

  const propertyRules = options.propertyRules ?? discoverPropertyRules(doc.styleSheets);

  const mount = () => {
    ensurePanelElement();
    const existing = doc.querySelector('vb-tune-panel');
    if (existing) existing.remove();

    const panel = /** @type {any} */ (doc.createElement('vb-tune-panel'));
    (doc.body ?? doc.documentElement)?.appendChild(panel);
    if (typeof panel.configure === 'function') {
      panel.configure({
        tokenSpecs,
        attrSpecs,
        meta,
        propertyRules,
        position,
        open,
        doc,
        win,
      });
    }
    return panel;
  };

  const panel = mount();
  return {
    panel,
    getPatch: () => (typeof panel?.getPatch === 'function' ? panel.getPatch() : { tokens: [], attrs: [] }),
    reset: () => {
      if (typeof panel?.reset === 'function') panel.reset();
    },
    destroy: () => {
      panel?.remove();
    },
  };
}

// Auto-initialize in browsers when loaded via a `<script src="...vb-tune.js">` tag.
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const autoScript = findTuneScript(document);
  if (autoScript) {
    void initVbTune({ script: autoScript });
  }
}
