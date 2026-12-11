#!/usr/bin/env node

/**
 * Internal Link & Anchor Checker
 *
 * Scans HTML files in a directory using linkedom + Node fs (no external
 * link-checker/superagent dependency) and verifies:
 * - Same-page fragment anchors (#id) exist as id or a[name] in the document
 * - Relative and root-relative internal file links resolve to existing targets
 * - Cross-file fragment anchors (page.html#id) exist in the target HTML file
 *
 * Usage:
 *   node scripts/quality/link-checker.js <directory> [--json]
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';

/**
 * @typedef {object} BrokenLink
 * @property {string} file - Relative path to the source HTML file
 * @property {string} href - Original href attribute value
 * @property {string} reason - Human-readable failure description
 */

/**
 * @typedef {object} LinkCheckResult
 * @property {number} filesChecked
 * @property {number} linksChecked
 * @property {BrokenLink[]} brokenLinks
 */

const SKIP_SCHEMES = /^(?:https?:|mailto:|tel:|javascript:|data:|blob:|sms:|about:|\/\/)/i;
const IGNORE_DIRS = new Set(['node_modules', '.git', '.beads', 'pagefind']);

/**
 * Recursively collect HTML files in a directory.
 * @param {string} dir
 * @param {string[]} [out]
 * @returns {string[]}
 */
function findHtmlFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      findHtmlFiles(full, out);
    } else if (entry.name.endsWith('.html') || entry.name.endsWith('.htm')) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Extract all anchor target IDs (id and a[name]) and anchor hrefs from an HTML file.
 * @param {string} filePath
 * @returns {{ ids: Set<string>, hrefs: string[] }}
 */
function parseFileLinks(filePath) {
  const html = readFileSync(filePath, 'utf8');
  const { document } = parseHTML(html);

  /** @type {Set<string>} */
  const ids = new Set();
  for (const el of document.querySelectorAll('[id]')) {
    const id = el.getAttribute('id');
    if (id) ids.add(id);
  }
  for (const el of document.querySelectorAll('a[name]')) {
    const name = el.getAttribute('name');
    if (name) ids.add(name);
  }

  /** @type {string[]} */
  const hrefs = [];
  for (const el of document.querySelectorAll('a[href]')) {
    const href = el.getAttribute('href');
    if (href !== null) hrefs.push(href.trim());
  }

  return { ids, hrefs };
}

/**
 * Resolve an internal link path to an existing file or directory path, or null.
 * @param {string} rawPath
 * @param {string} sourceFile
 * @param {string} rootDir
 * @returns {string | null}
 */
function resolveTargetPath(rawPath, sourceFile, rootDir) {
  let decoded = rawPath;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    // Keep rawPath if percent-encoding is malformed
  }

  if (decoded === '/') {
    const rootIndex = join(rootDir, 'index.html');
    if (existsSync(rootIndex)) return rootIndex;
    return existsSync(rootDir) ? rootDir : null;
  }

  const baseCandidate = decoded.startsWith('/')
    ? join(rootDir, decoded.slice(1))
    : resolve(dirname(sourceFile), decoded);

  const candidates = decoded.endsWith('/')
    ? [join(baseCandidate, 'index.html'), baseCandidate]
    : [baseCandidate, join(baseCandidate, 'index.html'), `${baseCandidate}.html`];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const stats = statSync(candidate);
    if (stats.isFile()) return candidate;
    if (stats.isDirectory() && existsSync(join(candidate, 'index.html'))) {
      return join(candidate, 'index.html');
    }
  }

  return null;
}

/**
 * Check all internal links and fragment anchors in HTML files under targetDir.
 * @param {string} targetDir
 * @returns {LinkCheckResult}
 */
export function checkInternalLinks(targetDir) {
  const rootDir = resolve(targetDir);
  if (!existsSync(rootDir)) {
    return {
      filesChecked: 0,
      linksChecked: 0,
      brokenLinks: [{ file: targetDir, href: '', reason: `Directory not found: ${targetDir}` }],
    };
  }

  const htmlFiles = statSync(rootDir).isDirectory() ? findHtmlFiles(rootDir) : [rootDir];
  const scanRoot = statSync(rootDir).isDirectory() ? rootDir : dirname(rootDir);

  /** @type {Map<string, { ids: Set<string>, hrefs: string[] }>} */
  const cache = new Map();
  const getParsed = (/** @type {string} */ filePath) => {
    let parsed = cache.get(filePath);
    if (!parsed) {
      parsed = parseFileLinks(filePath);
      cache.set(filePath, parsed);
    }
    return parsed;
  };

  /** @type {BrokenLink[]} */
  const brokenLinks = [];
  let linksChecked = 0;

  for (const filePath of htmlFiles) {
    const relFile = relative(scanRoot, filePath) || filePath;
    const { ids, hrefs } = getParsed(filePath);

    for (const href of hrefs) {
      if (!href || href === '#' || SKIP_SCHEMES.test(href)) continue;
      if (href.includes('{{') || href.includes('${')) continue;

      linksChecked++;

      const hashIdx = href.indexOf('#');
      const withoutHash = hashIdx === -1 ? href : href.slice(0, hashIdx);
      const rawFragment = hashIdx === -1 ? '' : href.slice(hashIdx + 1);
      const pathOnly = withoutHash.split('?')[0];

      let fragment = rawFragment;
      if (fragment) {
        try {
          fragment = decodeURIComponent(fragment);
        } catch {
          // Keep raw fragment
        }
      }

      if (!pathOnly) {
        if (fragment && !ids.has(fragment)) {
          brokenLinks.push({
            file: relFile,
            href,
            reason: `Missing anchor #${fragment} in ${relFile}`,
          });
        }
        continue;
      }

      const resolvedTarget = resolveTargetPath(pathOnly, filePath, scanRoot);
      if (!resolvedTarget) {
        brokenLinks.push({
          file: relFile,
          href,
          reason: `Missing target file: ${pathOnly}`,
        });
        continue;
      }

      if (fragment && (resolvedTarget.endsWith('.html') || resolvedTarget.endsWith('.htm'))) {
        const targetParsed = getParsed(resolvedTarget);
        if (!targetParsed.ids.has(fragment)) {
          brokenLinks.push({
            file: relFile,
            href,
            reason: `Missing anchor #${fragment} in ${relative(scanRoot, resolvedTarget)}`,
          });
        }
      }
    }
  }

  return {
    filesChecked: htmlFiles.length,
    linksChecked,
    brokenLinks,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const jsonOutput = args.includes('--json');
  const targetDir = args.find((a) => !a.startsWith('-')) || 'demos';
  const result = checkInternalLinks(targetDir);

  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `Checked ${result.linksChecked} internal links across ${result.filesChecked} HTML files: ${result.brokenLinks.length} errors`,
    );
    for (const item of result.brokenLinks) {
      console.log(`  - ${item.file}: ${item.href} (${item.reason})`);
    }
  }

  process.exit(result.brokenLinks.length === 0 ? 0 : 1);
}
