/**
 * Unit tests for Intl helpers and VbI18n in src/lib/i18n.js
 *
 * Covers script-aware isRTL(), cached Intl.Collator, Intl.PluralRules,
 * Intl.ListFormat, Intl.DisplayNames, Intl.DurationFormat + ISO duration
 * parsing, Intl.DateTimeFormat#formatRange(), Intl.Segmenter word counting,
 * and VbI18n regional locale precedence + plural message objects.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  isRTL,
  getCollator,
  pluralCategory,
  formatList,
  formatDisplayName,
  formatDateRange,
  parseISODuration,
  formatDuration,
  formatClockDuration,
  countWords,
  VbI18n,
} from '../../src/lib/i18n.js';

describe('i18n — script-aware isRTL', () => {
  it('identifies standard RTL and LTR locales', () => {
    assert.equal(isRTL('ar'), true);
    assert.equal(isRTL('he-IL'), true);
    assert.equal(isRTL('fa'), true);
    assert.equal(isRTL('en-US'), false);
    assert.equal(isRTL('ja-JP'), false);
  });

  it('distinguishes multi-script languages by script tag', () => {
    assert.equal(isRTL('uz-Latn'), false);
    assert.equal(isRTL('uz-Arab'), true);
    assert.equal(isRTL('ha-Latn'), false);
    assert.equal(isRTL('ha-Arab'), true);
  });
});

describe('i18n — getCollator', () => {
  it('sorts naturally with numeric: true and reuses cached instances', () => {
    const c1 = getCollator('en-US');
    const c2 = getCollator('en-US');
    assert.equal(c1, c2);
    const sorted = ['Item 10', 'Item 2', 'Item 1'].sort(c1.compare);
    assert.deepEqual(sorted, ['Item 1', 'Item 2', 'Item 10']);
  });

  it('respects locale collation order (Swedish ö sorts after z)', () => {
    const sv = getCollator('sv-SE');
    const en = getCollator('en-US');
    assert.ok(sv.compare('ö', 'z') > 0);
    assert.ok(en.compare('ö', 'z') < 0);
  });
});

describe('i18n — pluralCategory', () => {
  it('returns CLDR categories for English and Polish', () => {
    assert.equal(pluralCategory('en', 1), 'one');
    assert.equal(pluralCategory('en', 2), 'other');
    assert.equal(pluralCategory('pl', 1), 'one');
    assert.equal(pluralCategory('pl', 3), 'few');
    assert.equal(pluralCategory('pl', 5), 'many');
  });
});

describe('i18n — formatList', () => {
  it('formats conjunction and disjunction lists across locales', () => {
    assert.equal(formatList(['A', 'B', 'C'], 'en-US'), 'A, B, and C');
    assert.equal(formatList(['A', 'B', 'C'], 'fr', { type: 'conjunction' }), 'A, B et C');
    assert.equal(formatList(['PDF', 'PNG'], 'en-US', { type: 'disjunction' }), 'PDF or PNG');
    assert.equal(formatList(['PDF', 'PNG'], 'ja', { type: 'disjunction' }), 'PDFまたはPNG');
    assert.equal(formatList(['PDF', 'DOCX'], 'en-US', { type: 'conjunction', style: 'narrow' }), 'PDF, DOCX');
  });

  it('handles empty and single-item lists cleanly', () => {
    assert.equal(formatList([], 'en'), '');
    assert.equal(formatList(['Only'], 'en'), 'Only');
  });
});

describe('i18n — formatDisplayName', () => {
  it('translates language, region, currency and script codes', () => {
    assert.equal(formatDisplayName('ja', 'language', 'en'), 'Japanese');
    assert.equal(formatDisplayName('ja', 'language', 'fr'), 'japonais');
    assert.equal(formatDisplayName('ja', 'language', 'ja'), '日本語');
    assert.equal(formatDisplayName('JP', 'region', 'en'), 'Japan');
    assert.equal(formatDisplayName('EUR', 'currency', 'en'), 'Euro');
    assert.equal(formatDisplayName('Latn', 'script', 'en'), 'Latin');
  });

  it('supports fallback: none for unknown or invalid codes', () => {
    assert.equal(formatDisplayName('zzz', 'language', 'en', { fallback: 'none' }), undefined);
    assert.equal(formatDisplayName('not valid!', 'language', 'en', { fallback: 'none' }), undefined);
    assert.equal(formatDisplayName('not valid!', 'language', 'en'), 'not valid!');
  });
});

describe('i18n — parseISODuration, formatDuration & formatClockDuration', () => {
  it('parses standard and fractional ISO 8601 durations', () => {
    assert.deepEqual(parseISODuration('PT2H5M30S'), { hours: 2, minutes: 5, seconds: 30 });
    assert.deepEqual(parseISODuration('P3DT4H'), { days: 3, hours: 4 });
    assert.deepEqual(parseISODuration('PT1.5H'), { hours: 1, minutes: 30 });
    assert.deepEqual(parseISODuration('PT1.5S'), { seconds: 1, milliseconds: 500 });
    assert.equal(parseISODuration('P'), null);
    assert.equal(parseISODuration('PT'), null);
    assert.equal(parseISODuration('2026-04-10'), null);
  });

  it('formats durations in long, short, narrow and digital styles', () => {
    assert.equal(formatDuration('PT2H5M30S', 'en', { style: 'long' }), '2 hours, 5 minutes, 30 seconds');
    assert.equal(formatDuration('PT2H5M30S', 'en', { style: 'short' }), '2 hr, 5 min, 30 sec');
    assert.equal(formatDuration('PT2H5M30S', 'en', { style: 'digital' }), '2:05:30');
    assert.equal(formatDuration('PT5M30S', 'en', { style: 'digital' }), '5:30');
    assert.equal(formatDuration('not-a-duration', 'en'), null);
  });

  it('formats clock durations for sub-hour and multi-hour values', () => {
    assert.equal(formatClockDuration(0, 'en'), '0:00');
    assert.equal(formatClockDuration(30, 'en'), '0:30');
    assert.equal(formatClockDuration(900, 'en'), '15:00');
    assert.equal(formatClockDuration(3665, 'en'), '1:01:05');
  });
});

describe('i18n — formatDateRange', () => {
  it('collapses repeated month/year via Intl.DateTimeFormat#formatRange', () => {
    const sameMonth = formatDateRange(
      new Date(2026, 3, 3),
      new Date(2026, 3, 5),
      'en-US',
      { month: 'short', day: 'numeric' },
    );
    assert.match(sameMonth, /^Apr 3\s*[–-]\s*5$/);
    const crossMonth = formatDateRange(
      new Date(2026, 2, 30),
      new Date(2026, 3, 2),
      'en-US',
      { month: 'short', day: 'numeric' },
    );
    assert.match(crossMonth, /Mar 30\s*[–-]\s*Apr 2/);
  });
});

describe('i18n — countWords', () => {
  it('counts words accurately in spaced and unspaced scripts', () => {
    assert.equal(countWords('', 'en'), 0);
    assert.equal(countWords('   ', 'en'), 0);
    assert.equal(countWords('Hello, world! 3 items.', 'en'), 4);
    assert.ok(countWords('日本語のテスト文章です', 'ja') >= 4);
    assert.ok(countWords('中文测试句子', 'zh') >= 3);
  });
});

describe('i18n — VbI18n regional precedence and plurals', () => {
  it('prefers exact regional locale over generic primary subtag with key-level fallback', () => {
    const i18n = new VbI18n({
      locale: 'pt-BR',
      fallbackLocale: 'en',
      messages: {
        en: { greet: 'Hello', farewell: 'Goodbye', shared: 'Fallback' },
        pt: { greet: 'Olá (PT)', shared: 'Partilhado' },
        'pt-BR': { greet: 'Oi (BR)' },
      },
    });
    assert.equal(i18n.t('greet'), 'Oi (BR)');
    assert.equal(i18n.t('shared'), 'Partilhado');
    assert.equal(i18n.t('farewell'), 'Goodbye');
    assert.equal(i18n.t('missing.key'), 'missing.key');
  });

  it('selects plural forms from category objects via Intl.PluralRules', () => {
    const i18n = new VbI18n({
      locale: 'pl',
      fallbackLocale: 'en',
      messages: {
        pl: {
          files: {
            one: '{{count}} plik',
            few: '{{count}} pliki',
            many: '{{count}} plików',
            other: '{{count}} pliku',
          },
        },
      },
    });
    assert.equal(i18n.t('files', { count: 1 }), '1 plik');
    assert.equal(i18n.t('files', { count: 3 }), '3 pliki');
    assert.equal(i18n.t('files', { count: 5 }), '5 plików');
  });
});
