import { describe, it } from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { checkInternalLinks } from '../../../scripts/quality/link-checker.js';

const fixturesDir = resolve(import.meta.dirname, '../fixtures');
const checkerScript = resolve(import.meta.dirname, '../../../scripts/quality/link-checker.js');

/**
 * Run the standalone link-checker CLI against a directory.
 * @param {string} dir
 * @returns {{ passed: boolean, output: string }}
 */
function runLinkCheckerCli(dir) {
  try {
    const output = execFileSync(process.execPath, [checkerScript, dir], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return { passed: true, output };
  } catch (error) {
    const err = /** @type {{ stdout?: string, stderr?: string, message?: string }} */ (error);
    return { passed: false, output: err.stdout || err.stderr || err.message || '' };
  }
}

describe('link-checker', () => {
  describe('valid files', () => {
    it('passes directory with valid internal links and anchors', () => {
      const result = checkInternalLinks(`${fixturesDir}/valid`);
      assert.strictEqual(
        result.brokenLinks.length,
        0,
        `Expected 0 broken links, got: ${JSON.stringify(result.brokenLinks)}`,
      );
      assert.ok(result.filesChecked > 0, 'Should scan HTML fixture files');
      assert.ok(result.linksChecked > 0, 'Should check internal links');
    });

    it('exits 0 via CLI on valid directory', () => {
      const result = runLinkCheckerCli(`${fixturesDir}/valid`);
      assert.strictEqual(result.passed, true, `Expected CLI to pass, got: ${result.output}`);
      assert.match(result.output, /0 errors/);
    });
  });

  describe('invalid files', () => {
    it('fails on broken internal links and missing anchors', () => {
      const result = checkInternalLinks(`${fixturesDir}/invalid/link-checker`);
      assert.ok(result.brokenLinks.length >= 2, 'Expected broken anchor and missing page errors');

      const hrefs = result.brokenLinks.map((b) => b.href);
      assert.ok(hrefs.includes('#nonexistent'), `Expected #nonexistent in ${JSON.stringify(hrefs)}`);
      assert.ok(hrefs.includes('missing-page.html'), `Expected missing-page.html in ${JSON.stringify(hrefs)}`);
      assert.ok(!hrefs.includes('#existing'), 'Valid #existing anchor should not be flagged');
    });

    it('exits non-zero via CLI on broken links', () => {
      const result = runLinkCheckerCli(`${fixturesDir}/invalid/link-checker`);
      assert.strictEqual(result.passed, false, 'Expected broken links to fail CLI');
      assert.match(result.output, /#nonexistent/);
      assert.match(result.output, /missing-page\.html/);
    });
  });
});
