/**
 * Zero-drift gate for /docs/tokens/ (site/src/pages/docs/tokens/index.html).
 *
 * Verifies:
 *  1. 100% Core Token Coverage — every public --* token declared across all 16
 *     non-theme src/tokens/*.css files is documented in /docs/tokens/.
 *  2. Zero Phantom Tokens — every full --* custom property shown in <code>
 *     in /docs/tokens/ actually exists in src/tokens/ (including extensions/)
 *     or src/properties.css.
 *  3. No Stale Swatch Labels — no data-token="...-s|m|l" swatch or <token-row>
 *     carries legacy sm / md / lg labels.
 *  4. Literal Value Parity — key scale tables in /docs/tokens/ match the exact
 *     base declarations in src/tokens/*.css.
 *
 * Run: node --test tests/unit/tokens-docs-parity.test.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const docPath = resolve(root, 'site/src/pages/docs/tokens/index.html');
const docHtml = readFileSync(docPath, 'utf8');

/** @param {string} css */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** @param {string} value */
function normalizeValue(value) {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Parse public custom property declarations from a CSS file.
 * Keeps the first declaration per property so :root defaults take precedence
 * over later overrides (e.g. reduced-motion 0ms or dark-mode shifts).
 *
 * @param {string} filePath
 * @returns {Map<string, string>}
 */
function parseCssDeclarations(filePath) {
  const css = stripComments(readFileSync(filePath, 'utf8'));
  /** @type {Map<string, string>} */
  const decls = new Map();
  for (const m of css.matchAll(/(?:^|[;\s{])(--(?!_)[a-z0-9-]+)\s*:\s*([^;{}]+);/gm)) {
    const name = m[1];
    const value = normalizeValue(m[2]);
    if (!decls.has(name)) decls.set(name, value);
  }
  return decls;
}

/**
 * Collect all CSS files recursively under a directory (excluding themes/).
 *
 * @param {string} dir
 * @returns {string[]}
 */
function walkCss(dir) {
  /** @type {string[]} */
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'themes') continue;
      files.push(...walkCss(full));
    } else if (entry.name.endsWith('.css')) {
      files.push(full);
    }
  }
  return files;
}

// 16 non-theme core token files directly in src/tokens/ (index.css excluded)
const tokensDir = resolve(root, 'src/tokens');
const coreTokenFiles = readdirSync(tokensDir)
  .filter((name) => name.endsWith('.css') && name !== 'index.css')
  .sort();

/** @type {Map<string, string[]>} token -> source files */
const coreTokens = new Map();
for (const file of coreTokenFiles) {
  const decls = parseCssDeclarations(join(tokensDir, file));
  for (const token of decls.keys()) {
    const list = coreTokens.get(token);
    if (list) list.push(`src/tokens/${file}`);
    else coreTokens.set(token, [`src/tokens/${file}`]);
  }
}

// Full universe of defined tokens: src/tokens/** (incl. extensions/, excl. themes/) + src/properties.css
/** @type {Set<string>} */
const allDefinedTokens = new Set();
for (const filePath of walkCss(tokensDir)) {
  const css = stripComments(readFileSync(filePath, 'utf8'));
  for (const m of css.matchAll(/(?:^|[;\s{])(--[a-z0-9-]+)\s*:/gm)) {
    allDefinedTokens.add(m[1]);
  }
}
const propertiesCss = stripComments(readFileSync(resolve(root, 'src/properties.css'), 'utf8'));
for (const m of propertiesCss.matchAll(/@property\s+(--[a-z0-9-]+)/g)) {
  allDefinedTokens.add(m[1]);
}

// Extract all documented token mentions in /docs/tokens/ (exact boundary matches)
/** @type {Set<string>} */
const docTokensAnywhere = new Set();
for (const m of docHtml.matchAll(/(?<![a-z0-9-])(--[a-z0-9-]+)(?![a-z0-9-*])/g)) {
  docTokensAnywhere.add(m[1]);
}

// Extract all full --* tokens appearing inside <code>...</code> elements
const ALLOWED_EXAMPLE_TOKENS = new Set(['--btn-color']);
/** @type {Set<string>} */
const docCodeTokens = new Set();
for (const codeMatch of docHtml.matchAll(/<code\b[^>]*>([\s\S]*?)<\/code>/g)) {
  const body = codeMatch[1];
  for (const tokMatch of body.matchAll(/(?<![a-z0-9-])(--[a-z0-9-]+)(\*)?(?![a-z0-9-])/g)) {
    const token = tokMatch[1];
    const isWildcard = Boolean(tokMatch[2]);
    if (isWildcard) continue; // e.g. --color-gray-*
    if (token.startsWith('--_')) continue; // private component-local example (--_color, --_radius, --_inset)
    if (ALLOWED_EXAMPLE_TOKENS.has(token)) continue;
    docCodeTokens.add(token);
  }
}

// Parse <tr><td><code>--token</code></td><td>value</td> rows from tables in /docs/tokens/
/** @type {Map<string, string>} */
const docTableValues = new Map();
for (const rowMatch of docHtml.matchAll(
  /<tr>\s*<td>\s*<code>(--[a-z0-9-]+)<\/code>\s*<\/td>\s*<td>([\s\S]*?)<\/td>/g,
)) {
  const token = rowMatch[1];
  const rawCell = rowMatch[2].replace(/<[^>]+>/g, '');
  const value = normalizeValue(rawCell);
  if (!docTableValues.has(token)) {
    docTableValues.set(token, value);
  }
}

describe('/docs/tokens/ parity gate', () => {
  it('discovers all 16 non-theme core token modules', () => {
    assert.equal(coreTokenFiles.length, 16, `Expected 16 core token files, found: ${coreTokenFiles.join(', ')}`);
    assert.ok(coreTokens.size >= 250, `Expected at least 250 core tokens, found ${coreTokens.size}`);
  });

  it('documents 100% of public tokens from all 16 core src/tokens/*.css files', () => {
    /** @type {string[]} */
    const missing = [];
    for (const [token, sources] of coreTokens) {
      if (!docTokensAnywhere.has(token)) {
        missing.push(`${token} (defined in ${sources.join(', ')})`);
      }
    }
    assert.deepEqual(
      missing,
      [],
      'Core tokens missing from site/src/pages/docs/tokens/index.html — update /docs/tokens/ when adding tokens:\n  ' +
        missing.join('\n  '),
    );
  });

  it('has zero phantom tokens in <code> elements', () => {
    /** @type {string[]} */
    const phantom = [];
    for (const token of docCodeTokens) {
      if (!allDefinedTokens.has(token)) {
        phantom.push(token);
      }
    }
    assert.deepEqual(
      phantom.sort(),
      [],
      'Phantom tokens referenced in <code> on /docs/tokens/ that are not defined in src/tokens/ or src/properties.css',
    );
  });

  it('has no stale sm / md / lg swatch labels on -s / -m / -l specimens or <token-row> elements', () => {
    /** @type {string[]} */
    const stale = [];

    for (const m of docHtml.matchAll(/<([a-z-]+)\b[^>]*\bdata-token="([^"]+-(?:s|m|l))"[^>]*>([\s\S]*?)<\/\1>/g)) {
      const tokenAttr = m[2];
      const text = m[3].replace(/<[^>]+>/g, '').trim();
      if (/^(?:sm|md|lg)$/i.test(text)) {
        stale.push(`data-token="${tokenAttr}" has stale label "${text}"`);
      }
    }

    for (const m of docHtml.matchAll(/<token-row\b[^>]*>([\s\S]*?)<\/token-row>/g)) {
      const row = m[1];
      const meta = row.match(/<code\b[^>]*data-meta[^>]*>([\s\S]*?)<\/code>/);
      if (meta) {
        const label = meta[1].trim();
        if (/^(?:sm|md|lg)$/i.test(label)) {
          stale.push(`<token-row> carries stale label "${label}"`);
        }
      }
    }

    assert.deepEqual(stale, [], 'Stale sm/md/lg swatch labels found on /docs/tokens/');
  });

  it('maintains literal value parity for all key scale tables', () => {
    /** @type {Array<{ file: string, match: (token: string) => boolean }>} */
    const scaleChecks = [
      { file: 'colors.css', match: (t) => t.startsWith('--color-gray-') },
      { file: 'spacing.css', match: (t) => t === '--size-unit' },
      {
        file: 'typography.css',
        match: (t) => t.startsWith('--font-size-') || t.startsWith('--line-height-') || t.startsWith('--measure-'),
      },
      { file: 'borders.css', match: (t) => t.startsWith('--border-width-') || t.startsWith('--radius-') },
      { file: 'motion.css', match: (t) => t.startsWith('--duration-') },
      { file: 'sizing.css', match: (t) => t.startsWith('--content-') || t === '--size-touch-min' },
      { file: 'z-index.css', match: (t) => t.startsWith('--z-') },
      { file: 'breakpoints.css', match: (t) => t.startsWith('--bp-') },
    ];

    /** @type {string[]} */
    const mismatches = [];
    let checkedCount = 0;

    for (const { file, match } of scaleChecks) {
      const decls = parseCssDeclarations(join(tokensDir, file));
      for (const [token, expected] of decls) {
        if (!match(token)) continue;
        checkedCount += 1;
        const actual = docTableValues.get(token);
        if (actual === undefined) {
          mismatches.push(`${token} (${file}): missing table row in /docs/tokens/ (expected "${expected}")`);
        } else if (actual !== expected) {
          mismatches.push(`${token} (${file}): doc has "${actual}", CSS declares "${expected}"`);
        }
      }
    }

    assert.ok(checkedCount >= 55, `Expected at least 55 scale tokens verified, checked ${checkedCount}`);
    assert.deepEqual(
      mismatches,
      [],
      'Literal value drift between src/tokens/*.css and /docs/tokens/:\n  ' + mismatches.join('\n  '),
    );
  });
});
