import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const SYNTAX_PATH = resolve(ROOT, 'admin/reference/syntax.md');
const MAIN_CSS_PATH = resolve(ROOT, 'src/main.css');
const TOKENS_DIR = resolve(ROOT, 'src/tokens');
const THEMES_DIR = resolve(ROOT, 'src/tokens/themes');
const WEB_COMPONENTS_DIR = resolve(ROOT, 'src/web-components');

const syntaxMd = readFileSync(SYNTAX_PATH, 'utf8');
const mainCss = readFileSync(MAIN_CSS_PATH, 'utf8');

/**
 * Recursively collect all CSS custom property definitions (`--foo:`) in a directory.
 * @param {string} dir
 * @param {{ excludeDirs?: Set<string> }} [options]
 * @returns {Set<string>}
 */
function collectDefinedTokens(dir, { excludeDirs = new Set() } = {}) {
  /** @type {Set<string>} */
  const tokens = new Set();
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (excludeDirs.has(entry)) continue;
      for (const t of collectDefinedTokens(full, { excludeDirs })) {
        tokens.add(t);
      }
    } else if (entry.endsWith('.css')) {
      const content = readFileSync(full, 'utf8');
      for (const match of content.matchAll(/(--[a-z0-9-]+)\s*:/g)) {
        tokens.add(match[1]);
      }
    }
  }
  return tokens;
}

/**
 * List core web component directory names in `src/web-components/` (excluding `_`-prefixed helpers).
 * @returns {string[]}
 */
function listCoreWebComponents() {
  return readdirSync(WEB_COMPONENTS_DIR)
    .filter((name) => !name.startsWith('_') && statSync(resolve(WEB_COMPONENTS_DIR, name)).isDirectory())
    .sort();
}

/**
 * List theme stylesheet files in `src/tokens/themes/` (excluding index, templates, system helper, and accents).
 * @returns {string[]}
 */
function listThemeFiles() {
  return readdirSync(THEMES_DIR)
    .filter((file) => (
      file.endsWith('.css')
      && file !== 'index.css'
      && !file.includes('template')
      && file !== '_access-system.css'
      && file !== '_accents.css'
    ))
    .sort();
}

/**
 * Extract a section from `syntax.md` between two headings.
 * @param {string} startHeading
 * @param {string} nextHeading
 * @returns {string}
 */
function getSection(startHeading, nextHeading) {
  const start = syntaxMd.indexOf(startHeading);
  const end = syntaxMd.indexOf(nextHeading);
  assert.ok(start !== -1, `Missing section "${startHeading}" in admin/reference/syntax.md`);
  assert.ok(end !== -1 && end > start, `Missing next section "${nextHeading}" after "${startHeading}"`);
  return syntaxMd.slice(start, end);
}

describe('admin/reference/syntax.md doc-drift checks', () => {
  it('matches the canonical 9-layer @layer order declared in src/main.css', () => {
    const cssWithoutComments = mainCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const cssLayerMatch = cssWithoutComments.match(/^@layer\s+([^;]+);/m);
    assert.ok(cssLayerMatch, 'Expected canonical @layer order declaration in src/main.css');

    const srcLayers = cssLayerMatch[1]
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);

    assert.equal(srcLayers.length, 9, `Expected 9 canonical layers in src/main.css, got ${srcLayers.length}`);
    assert.deepEqual(srcLayers, [
      'tokens',
      'reset',
      'native-elements',
      'custom-elements',
      'web-components',
      'utils',
      'bundle-theme',
      'bundle-effects',
      'bundle-components',
    ]);

    const docLayerMatch = syntaxMd.match(/\*\*CSS Layer Order \(`src\/main\.css`\):\*\*\s*`([^`]+)`/);
    assert.ok(docLayerMatch, 'Expected "**CSS Layer Order (`src/main.css`):** `...`" line in syntax.md');

    const docLayers = docLayerMatch[1]
      .split('→')
      .map((name) => name.trim())
      .filter(Boolean);

    assert.deepEqual(
      docLayers,
      srcLayers,
      'CSS Layer Order in admin/reference/syntax.md drifted from src/main.css',
    );
  });

  it('documents only existing design tokens in Section 1 and omits deleted legacy scales', () => {
    const definedTokens = collectDefinedTokens(TOKENS_DIR, { excludeDirs: new Set(['themes']) });
    const sec1 = getSection('## 1. Design Tokens', '## 2. Native Elements');

    const tableTokens = new Set();
    for (const line of sec1.split('\n')) {
      if (!line.startsWith('|')) continue;
      for (const match of line.matchAll(/`(--[a-z0-9-]+)`/g)) {
        tableTokens.add(match[1]);
      }
    }

    assert.ok(tableTokens.size > 100, `Expected >100 documented tokens in Section 1, found ${tableTokens.size}`);

    const missingInSource = [...tableTokens].filter((token) => !definedTokens.has(token)).sort();
    assert.deepEqual(
      missingInSource,
      [],
      `Tokens documented in syntax.md Section 1 do not exist in src/tokens/: ${missingInSource.join(', ')}`,
    );

    // Ensure deleted legacy spacing/radius/shadow scales are absent from both source and Section 1 tables
    const deletedLegacyTokens = [
      '--space-3xs', '--space-2xs', '--space-xs', '--space-s', '--space-m',
      '--space-l', '--space-xl', '--space-2xl', '--space-3xl',
      '--radius-1', '--radius-2', '--radius-3', '--radius-4', '--radius-5', '--radius-6',
      '--shadow-1', '--shadow-3', '--shadow-4', '--shadow-5', '--shadow-6',
    ];
    for (const stale of deletedLegacyTokens) {
      assert.ok(
        !tableTokens.has(stale),
        `Stale removed token "${stale}" must not be listed in syntax.md Section 1 tables`,
      );
      assert.ok(
        !definedTokens.has(stale),
        `Expected legacy token "${stale}" to remain absent from src/tokens/`,
      );
    }

    // Ensure canonical t-shirt scales exist in both source and docs
    const requiredCanonicalTokens = [
      '--size-3xs', '--size-2xs', '--size-xs', '--size-s', '--size-m',
      '--size-l', '--size-xl', '--size-2xl', '--size-3xl',
      '--radius-xs', '--radius-s', '--radius-m', '--radius-l', '--radius-xl', '--radius-2xl', '--radius-full',
      '--shadow-xs', '--shadow-s', '--shadow-m', '--shadow-l', '--shadow-xl', '--shadow-2xl',
    ];
    for (const token of requiredCanonicalTokens) {
      assert.ok(definedTokens.has(token), `Missing canonical token ${token} in src/tokens/`);
      assert.ok(tableTokens.has(token), `Missing canonical token ${token} in syntax.md Section 1`);
    }
  });

  it('does not list extracted companion-package components as core src/web-components/', () => {
    const companionComponents = [
      'kanban-board',
      'gantt-chart',
      'work-item',
      'user-story',
      'color-palette',
      'spacing-specimen',
      'type-specimen',
    ];

    const coreDirs = new Set(listCoreWebComponents());
    for (const comp of companionComponents) {
      assert.ok(
        !coreDirs.has(comp),
        `Companion-package component "${comp}" should not exist in core src/web-components/`,
      );
    }

    const sec4 = getSection('## 4. Web Components', '## 5. Layout System');
    const sec4Lines = sec4.split('\n');

    // Collect component index table rows and detail headings (### `<tag>`)
    const indexTableRows = sec4Lines.filter((line) => line.startsWith('| `<'));
    const detailHeadings = sec4Lines.filter((line) => /^###\s+`<[a-z0-9-]+>`/.test(line));

    for (const comp of companionComponents) {
      const tag = `<${comp}>`;
      assert.ok(
        !indexTableRows.some((row) => row.includes(tag)),
        `Companion-package component ${tag} must not be listed in syntax.md Section 4 core component table`,
      );
      assert.ok(
        !detailHeadings.some((heading) => heading.includes(tag)),
        `Companion-package component ${tag} must not have a core detail heading in syntax.md Section 4`,
      );
    }

    // Every primary tag in the Section 4 index table must exist in src/web-components/
    /** @type {string[]} */
    const unknownCoreTags = [];
    for (const row of indexTableRows) {
      const firstCell = row.split('|')[1] ?? '';
      const match = firstCell.match(/`<([a-z0-9-]+)>/);
      if (match && !coreDirs.has(match[1])) {
        unknownCoreTags.push(match[1]);
      }
    }
    assert.deepEqual(
      unknownCoreTags,
      [],
      `Section 4 component index lists tags not found in src/web-components/: ${unknownCoreTags.join(', ')}`,
    );
  });

  it('keeps documented web component count and theme count accurate within source bounds', () => {
    const coreComponents = listCoreWebComponents();
    const themeFiles = listThemeFiles();

    // Web component count in Section 4 heading
    const sec4 = getSection('## 4. Web Components', '## 5. Layout System');
    const wcCountMatch = sec4.match(/### Component index \((\d+)\b/);
    assert.ok(wcCountMatch, 'Expected "### Component index (<N> ...)" heading in syntax.md Section 4');
    const docWcCount = Number(wcCountMatch[1]);
    assert.ok(
      Math.abs(docWcCount - coreComponents.length) <= 5,
      `Documented web component count (${docWcCount}) drifted from src/web-components/ (${coreComponents.length})`,
    );

    // Theme count in Section 1 Themes subsection
    const themesSection = getSection('### Themes (`src/tokens/themes/`)', '### Accents (`data-accent`)');
    const themeCountMatch = themesSection.match(/(\d+)\+?\s+themes total/);
    assert.ok(themeCountMatch, 'Expected "<N> themes total" claim in syntax.md Themes section');
    const docThemeCount = Number(themeCountMatch[1]);
    assert.ok(
      docThemeCount <= themeFiles.length && Math.abs(docThemeCount - themeFiles.length) <= 5,
      `Documented theme count (${docThemeCount}) drifted from src/tokens/themes/ (${themeFiles.length})`,
    );

    // Every theme listed in Personality, Extreme, and Accessibility rows must exist in src/tokens/themes/
    const themeFileSet = new Set(themeFiles);
    /** @type {string[]} */
    const missingThemes = [];
    for (const line of themesSection.split('\n')) {
      if (!line.startsWith('| **')) continue;
      const themesCell = line.split('|')[2] ?? '';
      for (const match of themesCell.matchAll(/`([a-z0-9-]+)`/g)) {
        const themeName = match[1];
        const exists = (
          themeFileSet.has(`_brand-${themeName}.css`)
          || themeFileSet.has(`_extreme-${themeName}.css`)
          || themeFileSet.has(`_${themeName.replace(/^a11y-/, 'access-')}.css`)
        );
        if (!exists) missingThemes.push(themeName);
      }
    }
    assert.deepEqual(
      missingThemes,
      [],
      `Themes listed in syntax.md not found in src/tokens/themes/: ${missingThemes.join(', ')}`,
    );
  });
});
