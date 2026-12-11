import { describe, it } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert';

/**
 * Lighthouse CI Config Tests
 *
 * Validates lighthouserc.json and the ad-hoc `npm run lighthouse` script
 * (`npx @lhci/cli autorun`). @lhci/cli is intentionally not installed as a
 * local devDependency because it pulls deprecated rimraf/glob/inflight trees.
 */

function loadConfig() {
  const configPath = resolve(process.cwd(), 'lighthouserc.json');
  return JSON.parse(readFileSync(configPath, 'utf8'));
}

describe('Lighthouse CI', () => {
  describe('configuration', () => {
    it('has lighthouserc.json configuration file', () => {
      const configPath = resolve(process.cwd(), 'lighthouserc.json');

      assert.ok(
        existsSync(configPath),
        'lighthouserc.json configuration file should exist'
      );
    });

    it('has valid configuration structure', () => {
      const config = loadConfig();

      assert.ok(config.ci, 'Config should have ci property');
      assert.ok(config.ci.collect, 'Config should have collect settings');
      assert.ok(config.ci.assert, 'Config should have assert settings');
      assert.ok(config.ci.assert.assertions, 'Config should have assertions');
    });

    it('targets the local test server URL (http://127.0.0.1:8123)', () => {
      const config = loadConfig();
      const urls = config.ci.collect.url;

      assert.ok(Array.isArray(urls) && urls.length > 0, 'collect.url should be a non-empty array');
      assert.strictEqual(
        urls[0],
        'http://127.0.0.1:8123',
        'collect.url should match scripts/test-server.mjs (http://127.0.0.1:8123)'
      );
    });

    it('has required budget thresholds configured', () => {
      const config = loadConfig();
      const assertions = config.ci.assert.assertions;

      assert.ok(assertions['categories:performance'], 'Should have performance threshold');
      assert.strictEqual(
        assertions['categories:performance'][1].minScore,
        0.9,
        'Performance threshold should be 0.9 (90%)'
      );

      assert.ok(assertions['categories:accessibility'], 'Should have accessibility threshold');
      assert.strictEqual(
        assertions['categories:accessibility'][1].minScore,
        1.0,
        'Accessibility threshold should be 1.0 (100%)'
      );

      assert.ok(assertions['categories:best-practices'], 'Should have best-practices threshold');
      assert.strictEqual(
        assertions['categories:best-practices'][1].minScore,
        0.9,
        'Best practices threshold should be 0.9 (90%)'
      );

      assert.ok(assertions['categories:seo'], 'Should have SEO threshold');
      assert.strictEqual(
        assertions['categories:seo'][1].minScore,
        1.0,
        'SEO threshold should be 1.0 (100%)'
      );
    });
  });

  describe('npm script', () => {
    it('has ad-hoc lighthouse script in package.json', () => {
      const pkgPath = resolve(process.cwd(), 'package.json');
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));

      assert.ok(pkg.scripts.lighthouse, 'package.json should have lighthouse script');
      assert.match(
        pkg.scripts.lighthouse,
        /npx @lhci\/cli autorun/,
        'lighthouse script should invoke @lhci/cli ad-hoc via npx'
      );
    });
  });
});
