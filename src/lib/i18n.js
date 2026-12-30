/**
 * i18n.js — Locale utilities and string swap class
 *
 * Provides centralized locale resolution used by VB format utilities,
 * RTL detection, and an optional VbI18n class for application-level
 * string swapping via data-i18n attributes.
 *
 * The VbI18n class is exported but NOT auto-initialized — it is the
 * application developer's responsibility to instantiate and configure it.
 *
 * @example
 * import { getLocale, isRTL } from './lib/i18n.js';
 * console.log(getLocale());  // 'en-US'
 * console.log(isRTL('ar'));  // true
 *
 * @example
 * import { VbI18n } from './lib/i18n.js';
 * const i18n = new VbI18n({
 *   messages: {
 *     fr: { 'actions.close': 'Fermer' },
 *     en: { 'actions.close': 'Close' },
 *   }
 * });
 * i18n.apply();
 */

// BCP 47 primary subtags written right-to-left (fallback when Intl.Locale
// script/textInfo inspection is unavailable)
export const RTL_LANGUAGES = new Set([
  'ar',   // Arabic
  'arc',  // Aramaic
  'dv',   // Dhivehi
  'fa',   // Persian
  'ha',   // Hausa (Arabic script)
  'he',   // Hebrew
  'khw',  // Khowar
  'ks',   // Kashmiri
  'ku',   // Kurdish (Sorani)
  'ps',   // Pashto
  'sd',   // Sindhi
  'ug',   // Uyghur
  'ur',   // Urdu
  'uz',   // Uzbek (Arabic script)
  'yi',   // Yiddish
]);

// ISO 15924 scripts written right-to-left (used with Intl.Locale#maximize
// when Intl.Locale#getTextInfo is unavailable)
const RTL_SCRIPTS = new Set([
  'Adlm', 'Arab', 'Hebr', 'Mand', 'Nkoo', 'Rohg', 'Samr', 'Syrc', 'Thaa', 'Yezi',
]);

// Languages where ruby annotation is conventional. Keep in sync with the
// data-ruby="auto" and rt font rules in src/native-elements/i18n/styles.css.
export const RUBY_LANGUAGES = new Set(['ja', 'zh', 'ko', 'yue', 'wuu']);

/**
 * Return the primary language subtag from a BCP 47 locale string.
 * @param {string} locale  e.g. 'zh-TW' → 'zh', 'en-US' → 'en'
 * @returns {string}
 */
export function primarySubtag(locale) {
  return locale.split('-')[0].toLowerCase();
}

/**
 * Determine if a locale is RTL.
 * Prefers Intl.Locale textInfo / maximized script so multi-script languages
 * such as uz-Latn vs uz-Arab and ha-Latn vs ha-Arab resolve accurately,
 * falling back to RTL_LANGUAGES for unsupported or unknown tags.
 * @param {string} [locale] - defaults to getLocale()
 * @returns {boolean}
 */
export function isRTL(locale) {
  const tag = locale ?? getLocale();
  try {
    const loc = /** @type {Intl.Locale & { getTextInfo?: () => { direction?: string }, textInfo?: { direction?: string } }} */ (
      new Intl.Locale(tag)
    );
    const info = typeof loc.getTextInfo === 'function' ? loc.getTextInfo() : loc.textInfo;
    if (info?.direction === 'rtl') return true;
    if (info?.direction === 'ltr') return false;
    const script = loc.script || loc.maximize?.().script;
    if (script) return RTL_SCRIPTS.has(script);
  } catch { /* malformed or unsupported tag — fall back to subtag table */ }
  return RTL_LANGUAGES.has(primarySubtag(tag));
}

/**
 * Determine if ruby annotations should be shown for a locale.
 * @param {string} [locale] - defaults to getLocale()
 * @returns {boolean}
 */
export function usesRuby(locale) {
  return RUBY_LANGUAGES.has(primarySubtag(locale ?? getLocale()));
}

/**
 * Get the active locale, in priority order:
 *   1. nearest [lang] ancestor of `el` (when an element is passed)
 *   2. <html lang> attribute
 *   3. navigator.language
 *   4. 'en' fallback
 * @param {Element} [el] - element whose nearest `[lang]` wins over the document
 * @returns {string}
 */
export function getLocale(el) {
  // A malformed tag (POSIX "en_US") would make every Intl constructor
  // throw, so it falls back to en-US like the calendar components do.
  return usableLocale(
    (el && /** @type {HTMLElement|null} */ (el.closest('[lang]'))?.lang) ||
    (typeof document !== 'undefined' ? document.documentElement?.lang : '') ||
    (typeof navigator !== 'undefined' ? navigator.language : '') ||
    'en',
  );
}

/**
 * Return `tag` when it is a usable BCP 47 locale, otherwise `fallback`.
 * Authors frequently write POSIX-style tags ("en_US"), which make every
 * Intl constructor throw RangeError.
 * @param {string|null|undefined} tag
 * @param {string} [fallback]
 * @returns {string}
 */
export function usableLocale(tag, fallback = 'en-US') {
  try {
    if (tag) { Intl.getCanonicalLocales(tag); return tag; }
  } catch { /* malformed tag — fall through */ }
  try {
    Intl.getCanonicalLocales(fallback);
    return fallback;
  } catch {
    return 'en-US';
  }
}

// CLDR first-day-of-week regions for engines without Intl.Locale weekInfo (e.g. Firefox).
// World default (001) is Monday (1); list Sunday (0), Saturday (6), and Friday (5) regions.
const SUNDAY_WEEK_REGIONS = new Set([
  'AS', 'AR', 'BD', 'BO', 'BR', 'BS', 'BW', 'BZ', 'CA', 'CO', 'DO', 'ET',
  'GT', 'GU', 'HK', 'HN', 'ID', 'IL', 'IN', 'JM', 'JP', 'KE', 'KH', 'KR',
  'LA', 'MH', 'MM', 'MO', 'MT', 'MX', 'MZ', 'NI', 'NP', 'PA', 'PE', 'PH',
  'PK', 'PR', 'PT', 'PY', 'SA', 'SG', 'SV', 'TH', 'TT', 'TW', 'UM', 'US',
  'VE', 'VI', 'VN', 'WS', 'ZA', 'ZW',
]);
const SATURDAY_WEEK_REGIONS = new Set([
  'AE', 'AF', 'BH', 'DJ', 'DZ', 'EG', 'IQ', 'IR', 'JO', 'KW', 'LY', 'OM',
  'QA', 'SD', 'SY', 'YE',
]);

/**
 * First day of the week (0 = Sunday … 6 = Saturday) for a BCP 47 locale.
 * Uses Intl.Locale#getWeekInfo() where shipped, falling back to the older
 * `weekInfo` accessor and then CLDR region defaults (for Firefox).
 * @param {string} localeTag
 * @returns {number}
 */
export function getFirstDayOfWeek(localeTag) {
  try {
    const loc = /** @type {Intl.Locale & { getWeekInfo?: () => { firstDay: number }, weekInfo?: { firstDay: number } }} */ (
      new Intl.Locale(localeTag)
    );
    const info = typeof loc.getWeekInfo === 'function' ? loc.getWeekInfo() : loc.weekInfo;
    if (info && Number.isInteger(info.firstDay)) return info.firstDay % 7;
    const region = loc.maximize?.().region;
    if (region) {
      if (SUNDAY_WEEK_REGIONS.has(region)) return 0;
      if (SATURDAY_WEEK_REGIONS.has(region)) return 6;
      if (region === 'MV') return 5;
      return 1;
    }
  } catch { /* fallback */ }
  return 0;
}

// ============================================================
// Cached Intl helpers
//
// Creating Intl formatters repeatedly inside tight loops (sorting,
// typing, formatting many rows) is expensive. These helpers reuse
// instances across calls in small bounded caches (FIFO, capped at 64).
// ============================================================

const CACHE_MAX = 64;

/**
 * @template T
 * @param {Map<string, T>} map
 * @param {string} key
 * @param {() => T} create
 * @returns {T}
 */
function cached(map, key, create) {
  const hit = map.get(key);
  if (hit !== undefined) return hit;
  const val = create();
  if (map.size >= CACHE_MAX) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, val);
  return val;
}

/**
 * Build a deterministic cache key from a locale and plain options object.
 * @param {string} locale
 * @param {object} [options]
 * @returns {string}
 */
function optionsKey(locale, options) {
  if (!options) return locale;
  const rec = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (options));
  const keys = Object.keys(rec).filter((k) => rec[k] !== undefined).sort();
  if (!keys.length) return locale;
  return `${locale}|${keys.map((k) => `${k}=${String(rec[k])}`).join('&')}`;
}

/** @type {Map<string, Intl.Collator>} */
const collatorCache = new Map();
/** @type {Map<string, Intl.PluralRules>} */
const pluralCache = new Map();
/** @type {Map<string, Intl.NumberFormat>} */
const numberCache = new Map();
/** @type {Map<string, Intl.DateTimeFormat>} */
const dateCache = new Map();
/** @type {Map<string, Intl.ListFormat>} */
const listCache = new Map();
/** @type {Map<string, Intl.DisplayNames>} */
const displayNameCache = new Map();
/** @type {Map<string, any>} */
const durationCache = new Map();
/** @type {Map<string, Intl.Segmenter>} */
const segmenterCache = new Map();

/**
 * Return a cached Intl.Collator for locale-aware sorting.
 * Defaults to `{ numeric: true, sensitivity: 'base' }` so natural numbers
 * ("Item 2" < "Item 10") and case/diacritics sort predictably.
 * @param {string} [locale]
 * @param {Intl.CollatorOptions} [options]
 * @returns {Intl.Collator}
 */
export function getCollator(locale, options = { numeric: true, sensitivity: 'base' }) {
  const loc = usableLocale(locale ?? getLocale());
  return cached(collatorCache, optionsKey(loc, /** @type {Record<string, unknown>} */ (options)), () =>
    new Intl.Collator(loc, options),
  );
}

/**
 * Return a cached Intl.PluralRules instance.
 * @param {string} [locale]
 * @param {Intl.PluralRulesOptions} [options]
 * @returns {Intl.PluralRules}
 */
export function getPluralRules(locale, options) {
  const loc = usableLocale(locale ?? getLocale());
  return cached(pluralCache, optionsKey(loc, /** @type {Record<string, unknown>} */ (options)), () =>
    new Intl.PluralRules(loc, options),
  );
}

/**
 * Return the CLDR plural category ('zero'|'one'|'two'|'few'|'many'|'other')
 * for `count` in `locale`.
 * @param {string | undefined} locale
 * @param {number} count
 * @param {Intl.PluralRulesOptions} [options]
 * @returns {Intl.LDMLPluralRule}
 */
export function pluralCategory(locale, count, options) {
  try {
    return getPluralRules(locale, options).select(count);
  } catch {
    return count === 1 ? 'one' : 'other';
  }
}

/**
 * Return a cached Intl.NumberFormat instance.
 * @param {string} [locale]
 * @param {Intl.NumberFormatOptions} [options]
 * @returns {Intl.NumberFormat}
 */
export function getNumberFormat(locale, options) {
  const loc = usableLocale(locale ?? getLocale());
  return cached(numberCache, optionsKey(loc, /** @type {Record<string, unknown>} */ (options)), () =>
    new Intl.NumberFormat(loc, options),
  );
}

/**
 * Format a sequence of items into a locale-aware list string via Intl.ListFormat.
 * @param {Iterable<string>} items
 * @param {string} [locale]
 * @param {Intl.ListFormatOptions} [options]
 * @returns {string}
 */
export function formatList(items, locale, options = {}) {
  const list = Array.from(items, (item) => String(item));
  if (list.length === 0) return '';
  if (list.length === 1) return list[0];
  const loc = usableLocale(locale ?? getLocale());
  const opts = /** @type {Intl.ListFormatOptions} */ ({
    style: 'long',
    type: 'conjunction',
    ...options,
  });
  try {
    const lf = cached(listCache, optionsKey(loc, /** @type {Record<string, unknown>} */ (opts)), () =>
      new Intl.ListFormat(loc, opts),
    );
    return lf.format(list);
  } catch {
    return list.join(', ');
  }
}

/**
 * Format a language, region, currency, script, calendar, or dateTimeField code
 * into its localized display name via Intl.DisplayNames.
 * Returns `undefined` when `options.fallback === 'none'` and the code is
 * unknown or rejected by Intl; otherwise falls back to `code`.
 * @param {string} code
 * @param {Intl.DisplayNamesType} [type='language']
 * @param {string} [locale]
 * @param {Omit<Intl.DisplayNamesOptions, 'type'>} [options]
 * @returns {string | undefined}
 */
export function formatDisplayName(code, type = 'language', locale, options = {}) {
  if (!code) return options.fallback === 'none' ? undefined : '';
  const loc = usableLocale(locale ?? getLocale());
  /** @type {Intl.DisplayNamesOptions} */
  const opts = { type, ...options };
  try {
    const dn = cached(displayNameCache, optionsKey(loc, opts), () =>
      new Intl.DisplayNames(loc, opts),
    );
    return dn.of(code);
  } catch {
    return options.fallback === 'none' ? undefined : code;
  }
}

/**
 * Format a start..end date/time range via Intl.DateTimeFormat#formatRange(),
 * collapsing duplicate year, month, or AM/PM tokens automatically per locale.
 * @param {Date | number} start
 * @param {Date | number} end
 * @param {string} [locale]
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string}
 */
export function formatDateRange(start, end, locale, options = { dateStyle: 'medium' }) {
  const loc = usableLocale(locale ?? getLocale());
  const dtf = cached(dateCache, optionsKey(loc, /** @type {Record<string, unknown>} */ (options)), () =>
    new Intl.DateTimeFormat(loc, options),
  );
  if (typeof dtf.formatRange === 'function') {
    return dtf.formatRange(start, end);
  }
  return `${dtf.format(start)} – ${dtf.format(end)}`;
}

/**
 * Parse an ISO 8601 duration string (e.g. "PT2H5M30S", "P3DT4H", "P2W", "PT1.5S")
 * into an integer-field object suitable for Intl.DurationFormat.
 * Returns null if the string is not a valid ISO 8601 duration.
 * @param {string} raw
 * @returns {Record<string, number> | null}
 */
export function parseISODuration(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  // Require at least one designator; reject bare "P" or "PT".
  const m = trimmed.match(
    /^P(?:(\d+(?:[.,]\d+)?)Y)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i,
  );
  if (!m) return null;
  if (m.slice(1).every((part) => part === undefined)) return null;

  const num = (/** @type {string | undefined} */ s) => (s === undefined ? undefined : Number(s.replace(',', '.')));
  const years = num(m[1]);
  const months = num(m[2]);
  const weeks = num(m[3]);
  const days = num(m[4]);
  let hours = num(m[5]);
  let minutes = num(m[6]);
  let seconds = num(m[7]);
  /** @type {number | undefined} */
  let milliseconds;

  // Intl.DurationFormat requires integer fields: cascade fractional hours/minutes/seconds.
  if (hours !== undefined && !Number.isInteger(hours)) {
    const frac = hours % 1;
    hours = Math.trunc(hours);
    minutes = (minutes ?? 0) + frac * 60;
  }
  if (minutes !== undefined && !Number.isInteger(minutes)) {
    const frac = minutes % 1;
    minutes = Math.trunc(minutes);
    seconds = (seconds ?? 0) + frac * 60;
  }
  if (seconds !== undefined && !Number.isInteger(seconds)) {
    const frac = seconds % 1;
    seconds = Math.trunc(seconds);
    milliseconds = Math.round(frac * 1000);
  }

  /** @type {Record<string, number>} */
  const out = {};
  if (years !== undefined) out.years = Math.trunc(years);
  if (months !== undefined) out.months = Math.trunc(months);
  if (weeks !== undefined) out.weeks = Math.trunc(weeks);
  if (days !== undefined) out.days = Math.trunc(days);
  if (hours !== undefined) out.hours = hours;
  if (minutes !== undefined) out.minutes = minutes;
  if (seconds !== undefined) out.seconds = seconds;
  if (milliseconds !== undefined && milliseconds > 0) out.milliseconds = milliseconds;
  return out;
}

/** @type {readonly [string, string][]} */
const DURATION_UNITS = [
  ['years', 'year'],
  ['months', 'month'],
  ['weeks', 'week'],
  ['days', 'day'],
  ['hours', 'hour'],
  ['minutes', 'minute'],
  ['seconds', 'second'],
  ['milliseconds', 'millisecond'],
];

/**
 * Clock-style digital duration ("0:00", "3:20", "1:02:05") in the given locale.
 * Uses Intl.DurationFormat (digital) when available — re-rendering its padded
 * leading unit unpadded via formatToParts() — and falls back to a localized
 * Intl.NumberFormat m:ss / h:mm:ss format.
 * @param {number} seconds
 * @param {string} [locale]
 * @returns {string}
 */
export function formatClockDuration(seconds, locale) {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const loc = usableLocale(locale ?? getLocale());
  const nf = getNumberFormat(loc, { useGrouping: false });
  const DF = /** @type {any} */ (Intl).DurationFormat;

  if (DF) {
    try {
      const df = cached(durationCache, optionsKey(loc, { style: 'digital', hoursDisplay: 'auto' }), () =>
        new DF(loc, { style: 'digital', hoursDisplay: 'auto' }),
      );
      const parts = df.formatToParts({ hours: h, minutes: m, seconds: s });
      let first = true;
      return parts.map((/** @type {{ type: string, value: string, unit?: string }} */ p) => {
        if (first && p.type === 'integer') {
          first = false;
          return nf.format(p.unit === 'hour' ? h : m);
        }
        return p.value;
      }).join('');
    } catch { /* fall through */ }
  }

  const zero = nf.format(0);
  const pad = (/** @type {number} */ n) => nf.format(n).padStart(2, zero);
  return h > 0 ? `${nf.format(h)}:${pad(m)}:${pad(s)}` : `${nf.format(m)}:${pad(s)}`;
}

/**
 * Format an ISO 8601 duration string, a duration object, or a count of seconds
 * via Intl.DurationFormat (with a localized unit-list fallback when unavailable).
 * Returns null if `input` is an invalid ISO duration string or non-finite number.
 * @param {string | number | Record<string, number>} input
 * @param {string} [locale]
 * @param {{ style?: 'long' | 'short' | 'narrow' | 'digital', hoursDisplay?: 'auto' | 'always' }} [options]
 * @returns {string | null}
 */
export function formatDuration(input, locale, options = {}) {
  /** @type {Record<string, number> | null} */
  let parts;
  if (typeof input === 'string') {
    parts = parseISODuration(input);
    if (!parts) return null;
  } else if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) return null;
    const total = Math.floor(input);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    parts = h > 0 ? { hours: h, minutes: m, seconds: s } : m > 0 ? { minutes: m, seconds: s } : { seconds: s };
  } else if (input && typeof input === 'object') {
    parts = input;
  } else {
    return null;
  }

  const loc = usableLocale(locale ?? getLocale());
  const style = options.style || 'short';
  const DF = /** @type {any} */ (Intl).DurationFormat;

  if (style === 'digital') {
    const hasSubDayOnly = !parts.years && !parts.months && !parts.weeks && !parts.days && !parts.milliseconds;
    if (hasSubDayOnly) {
      const totalSec = (parts.hours ?? 0) * 3600 + (parts.minutes ?? 0) * 60 + (parts.seconds ?? 0);
      return formatClockDuration(totalSec, loc);
    }
  }

  if (DF) {
    try {
      const opts = { style, ...(options.hoursDisplay ? { hoursDisplay: options.hoursDisplay } : {}) };
      const df = cached(durationCache, optionsKey(loc, opts), () => new DF(loc, opts));
      return df.format(parts);
    } catch { /* fall through */ }
  }

  // Fallback when Intl.DurationFormat is unavailable
  const unitDisplay = style === 'long' || style === 'narrow' ? style : 'short';
  /** @type {string[]} */
  const formatted = [];
  for (const [field, unit] of DURATION_UNITS) {
    const value = parts[field];
    if (value === undefined || value === 0) continue;
    try {
      formatted.push(getNumberFormat(loc, { style: 'unit', unit, unitDisplay }).format(value));
    } catch {
      formatted.push(`${value} ${unit}`);
    }
  }
  if (!formatted.length) {
    try {
      return getNumberFormat(loc, { style: 'unit', unit: 'second', unitDisplay }).format(0);
    } catch {
      return '0s';
    }
  }
  return formatList(formatted, loc, { type: 'unit', style: unitDisplay });
}

/**
 * Count words in `text` using Intl.Segmenter (word granularity, isWordLike),
 * so unspaced scripts such as Chinese, Japanese and Thai count words accurately.
 * Falls back to whitespace splitting when Intl.Segmenter is unavailable.
 * @param {string} text
 * @param {string} [locale]
 * @returns {number}
 */
export function countWords(text, locale) {
  if (!text || !text.trim()) return 0;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    try {
      const loc = usableLocale(locale ?? getLocale());
      const seg = cached(segmenterCache, `${loc}|word`, () =>
        new Intl.Segmenter(loc, { granularity: 'word' }),
      );
      let count = 0;
      for (const s of seg.segment(text)) {
        if (s.isWordLike) count++;
      }
      return count;
    } catch { /* fall through */ }
  }
  return text.trim().split(/\s+/).length;
}

// ============================================================
// VbI18n — String Swap Manager
// Exported for application use, not auto-initialized.
// ============================================================

export class VbI18n {
  /**
   * @param {object} [config]
   * @param {string} [config.locale]              Active locale (default: getLocale())
   * @param {Record<string, Record<string, string | Record<string, string>>>} [config.messages]  Map of locale → key → string or plural map
   * @param {string} [config.fallbackLocale]      Locale to use if key missing (default: 'en')
   * @param {HTMLElement|Document} [config.root]  Root element to search for data-i18n (default: document)
   */
  constructor({ locale, messages = {}, fallbackLocale = 'en', root = typeof document !== 'undefined' ? document : undefined } = {}) {
    this.locale = locale ?? getLocale();
    this.messages = messages;
    this.fallbackLocale = fallbackLocale;
    this.root = root;
  }

  /**
   * Look up a translation key with exact-locale → base-language → fallback-locale
   * precedence. If the matched entry is an object of Intl.PluralRules categories
   * (e.g. `{ one: '{{count}} item', other: '{{count}} items' }`) and `vars.count`
   * is numeric, selects the matching plural form for the active locale.
   * @param {string} key
   * @param {Record<string, string | number>} [vars]  Variable substitution: { name: 'World', count: 3 }
   * @returns {string}
   */
  t(key, vars = {}) {
    const base = primarySubtag(this.locale);
    const entry =
      this.messages[this.locale]?.[key]
      ?? this.messages[base]?.[key]
      ?? this.messages[this.fallbackLocale]?.[key];

    let str;
    if (entry && typeof entry === 'object') {
      const count = typeof vars.count === 'number' ? vars.count : Number(vars.count);
      const cat = Number.isFinite(count) ? pluralCategory(this.locale, count) : 'other';
      str = entry[cat] ?? entry.other ?? key;
    } else {
      str = entry ?? key;
    }

    for (const [varKey, varVal] of Object.entries(vars)) {
      str = str.replaceAll(`{{${varKey}}}`, String(varVal));
    }
    return str;
  }

  /**
   * Apply translations to all [data-i18n] elements under root.
   *
   * data-i18n="key"           → sets textContent
   * data-i18n-attr="attr"     → sets the named attribute instead
   * data-i18n-vars='{"n":3}'  → JSON variable map for interpolation
   */
  apply(root = this.root) {
    if (!root) return;
    const elements = root.querySelectorAll('[data-i18n]');

    for (const rawEl of elements) {
      const el = /** @type {HTMLElement} */ (rawEl);
      const key = el.dataset.i18n ?? '';
      const attr = el.dataset.i18nAttr;
      const vars = el.dataset.i18nVars ? JSON.parse(el.dataset.i18nVars) : {};
      const translated = this.t(key, vars);

      if (attr) {
        el.setAttribute(attr, translated);
      } else if (el.children.length === 0) {
        el.textContent = translated;
      } else {
        const textNode = [...el.childNodes].find(n => n.nodeType === Node.TEXT_NODE);
        if (textNode) {
          textNode.textContent = translated;
        } else {
          el.prepend(document.createTextNode(translated));
        }
      }
    }
  }

  /**
   * Load messages for a locale from a URL.
   * @param {string} locale
   * @param {string} url
   * @returns {Promise<void>}
   */
  async load(locale, url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`VbI18n: failed to load messages from ${url}`);
    const data = await res.json();
    this.messages[locale] = { ...(this.messages[locale] ?? {}), ...data };
  }

  /**
   * Set the active locale, apply translations, and emit vb:locale-change.
   * @param {string} locale  BCP 47 locale string
   */
  setLocale(locale) {
    this.locale = locale;
    this.apply();
    document.dispatchEvent(new CustomEvent('vb:locale-change', {
      bubbles: true,
      detail: { locale },
    }));
  }

  /**
   * Listen for vb:locale-change events and auto-apply translations.
   * @returns {() => void} cleanup function
   */
  watch() {
    const handler = (e) => {
      this.locale = e.detail.locale;
      this.apply();
    };
    document.addEventListener('vb:locale-change', handler);
    return () => document.removeEventListener('vb:locale-change', handler);
  }
}
