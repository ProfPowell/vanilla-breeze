/**
 * Zero-drift parity guard between src/lib/theme-data.js and
 * site/src/pages/docs/themes/index.html.
 *
 * Ensures every theme, accent, accessibility modifier, showcase demo link,
 * and inbound anchor stays in sync, with zero <div> wrappers, zero inline
 * styles, and zero broken static non-core data-theme boxes.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ALL_THEMES,
  COLOR_ACCENTS,
  ACCESSIBILITY_THEMES,
  PERSONALITY_THEMES,
  SHOWCASE_THEMES,
  COMMUNITY_THEMES,
  BUNDLE_THEMES,
  THEME_GROUPS,
} from '../../src/lib/theme-data.js';

const ROOT = resolve(import.meta.dirname, '../..');
const DOC_PATH = resolve(ROOT, 'site/src/pages/docs/themes/index.html');
const DEMOS_DIR = resolve(ROOT, 'demos/examples/demos');

const rawHtml = readFileSync(DOC_PATH, 'utf8');

/** Strip <code-block> and <script> contents to inspect live markup only. */
const liveHtml = rawHtml
  .replace(/<code-block\b[^>]*>[\s\S]*?<\/code-block>/g, '')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');

const CORE_THEME_TOKENS = new Set([
  ...PERSONALITY_THEMES.map((t) => t.id),
  ...ACCESSIBILITY_THEMES.map((t) => t.id),
]);

const REQUIRED_ANCHORS = [
  'using-themes',
  'site-themes',
  'color-themes',
  'accents',
  'accent-values',
  'accent-scope',
  'personality-themes',
  'personality',
  'modern',
  'minimal',
  'classic',
  'extreme-themes',
  'accessibility-themes',
  'high-contrast',
  'large-text',
  'dyslexia',
  'dark-mode',
  'custom-themes',
  'fluid-scaling',
  'extensions',
];

describe('docs/themes parity with src/lib/theme-data.js', () => {
  test('every theme in ALL_THEMES (46/46) appears in #theme-stage-brand and has a preview trigger', () => {
    assert.equal(
      ALL_THEMES.length,
      PERSONALITY_THEMES.length + SHOWCASE_THEMES.length + COMMUNITY_THEMES.length + BUNDLE_THEMES.length,
    );

    const selectMatch = liveHtml.match(/<select\b[^>]*\bid="theme-stage-brand"[^>]*>([\s\S]*?)<\/select>/);
    assert.ok(selectMatch, 'Expected <select id="theme-stage-brand"> in docs/themes/index.html');

    const selectBody = selectMatch[1];
    const optionValues = [...selectBody.matchAll(/<option\b[^>]*\bvalue="([^"]+)"/g)].map((m) => m[1]);
    const expectedIds = ALL_THEMES.map((t) => t.id);

    const missingInSelect = expectedIds.filter((id) => !optionValues.includes(id));
    const extraInSelect = optionValues.filter((id) => !expectedIds.includes(id));
    assert.deepEqual(missingInSelect, [], `Missing themes in #theme-stage-brand: ${missingInSelect.join(', ')}`);
    assert.deepEqual(extraInSelect, [], `Unknown themes in #theme-stage-brand: ${extraInSelect.join(', ')}`);

    const optgroupLabels = [...selectBody.matchAll(/<optgroup\b[^>]*\blabel="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(
      optgroupLabels,
      THEME_GROUPS.map((g) => g.label),
      'Expected #theme-stage-brand <optgroup> labels to match THEME_GROUPS',
    );

    const previewButtons = new Set(
      [...liveHtml.matchAll(/data-preview-theme="([^"]+)"/g)].map((m) => m[1]),
    );
    const missingTriggers = expectedIds.filter((id) => !previewButtons.has(id));
    assert.deepEqual(
      missingTriggers,
      [],
      `Missing [data-preview-theme] trigger for: ${missingTriggers.join(', ')}`,
    );
  });

  test('every accent in COLOR_ACCENTS and every modifier in ACCESSIBILITY_THEMES is documented', () => {
    const accentSelect = liveHtml.match(/<select\b[^>]*\bid="theme-stage-accent"[^>]*>([\s\S]*?)<\/select>/);
    assert.ok(accentSelect, 'Expected <select id="theme-stage-accent">');

    const accentOptions = [...accentSelect[1].matchAll(/<option\b[^>]*\bvalue="([^"]+)"/g)].map((m) => m[1]);
    const expectedAccents = COLOR_ACCENTS.map((a) => a.id);
    assert.deepEqual(accentOptions, expectedAccents, 'Expected #theme-stage-accent options to match COLOR_ACCENTS');

    for (const accent of COLOR_ACCENTS) {
      assert.ok(
        liveHtml.includes(`<code>${accent.id}</code>`),
        `Expected accent "${accent.id}" documented in accents table`,
      );
    }

    for (const a11y of ACCESSIBILITY_THEMES) {
      assert.ok(
        liveHtml.includes(`value="${a11y.id}"`),
        `Expected stage checkbox for accessibility theme "${a11y.id}"`,
      );
      assert.ok(
        liveHtml.includes(`data-theme="${a11y.id}"`),
        `Expected live scoped preview for accessibility theme "${a11y.id}"`,
      );
    }
  });

  test('contains zero raw <div> elements and zero inline style="..." attributes', () => {
    const divMatches = [...rawHtml.matchAll(/<\/?div\b/gi)];
    assert.equal(divMatches.length, 0, `Found ${divMatches.length} <div> tag(s) in docs/themes/index.html`);

    const inlineStyles = [...rawHtml.matchAll(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi)];
    assert.equal(
      inlineStyles.length,
      0,
      `Found ${inlineStyles.length} inline style attribute(s) in docs/themes/index.html`,
    );
  });

  test('contains zero broken static non-core data-theme boxes outside <code-block>', () => {
    /** @type {string[]} */
    const nonCoreStatic = [];
    for (const m of liveHtml.matchAll(/\bdata-theme="([^"]+)"/g)) {
      const tokens = m[1].split(/\s+/).filter(Boolean);
      for (const token of tokens) {
        if (!CORE_THEME_TOKENS.has(token)) {
          nonCoreStatic.push(m[0]);
        }
      }
    }
    assert.deepEqual(
      nonCoreStatic,
      [],
      `Found static non-core data-theme attribute(s) outside <code-block>: ${nonCoreStatic.join(', ')}`,
    );
  });

  test('every /docs/examples/demos/*.html link resolves to a real file in demos/examples/demos/', () => {
    const demoLinks = [...liveHtml.matchAll(/href="\/docs\/examples\/demos\/([^"#?]+\.html)"/g)].map((m) => m[1]);
    assert.ok(demoLinks.length >= 8, `Expected at least 8 showcase demo links, found ${demoLinks.length}`);

    const missing = demoLinks.filter((file) => !existsSync(resolve(DEMOS_DIR, file)));
    assert.deepEqual(missing, [], `Broken showcase demo link(s): ${missing.join(', ')}`);
  });

  test('preserves all required inbound anchor IDs with no duplicate IDs', () => {
    const ids = [...liveHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    const idSet = new Set(ids);

    const missingAnchors = REQUIRED_ANCHORS.filter((id) => !idSet.has(id));
    assert.deepEqual(missingAnchors, [], `Missing required anchor ID(s): ${missingAnchors.join(', ')}`);

    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    const duplicates = [...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
    assert.deepEqual(duplicates, [], `Duplicate ID(s) in docs/themes/index.html: ${duplicates.join(', ')}`);
  });
});
