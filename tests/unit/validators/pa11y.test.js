/**
 * Accessibility Validator Tests (Playwright + @axe-core/playwright)
 *
 * Replaces legacy `pa11y` (not installed; required Puppeteer's Chromium) with
 * Playwright + `@axe-core/playwright` against the accessibility HTML fixtures.
 *
 * Runs as a blocking step in CI's `component-tests` job (where Chromium is
 * installed). Skips cleanly when Playwright, `@axe-core/playwright`, or a
 * Chromium binary is unavailable (e.g. unit-only environments).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const fixturesDir = resolve(import.meta.dirname, '../fixtures');

/** @type {import('playwright').Browser | null} */
let browser = null;
/** @type {typeof import('@axe-core/playwright').default | null} */
let AxeBuilder = null;
/** @type {string | null} */
let unavailableReason = null;

try {
  const pw = await import('playwright');
  const axe = await import('@axe-core/playwright');
  AxeBuilder = axe.default;
  try {
    browser = await pw.chromium.launch();
  } catch (err) {
    unavailableReason = `Playwright Chromium unavailable: ${err?.message || err}`;
  }
} catch (err) {
  unavailableReason = `Playwright or @axe-core/playwright not installed: ${err?.message || err}`;
}

/**
 * Run axe WCAG 2.1 AA analysis against a local HTML fixture.
 * @param {string} filePath
 */
async function analyzeFixture(filePath) {
  assert.ok(browser && AxeBuilder, 'Playwright Chromium and AxeBuilder must be initialized');
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(pathToFileURL(filePath).href, { waitUntil: 'load' });
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    return results;
  } finally {
    await context.close();
  }
}

const skipOpts = unavailableReason ? { skip: unavailableReason } : {};

describe('accessibility (@axe-core/playwright)', skipOpts, () => {
  before(() => {
    assert.ok(browser && AxeBuilder, 'Playwright Chromium and AxeBuilder must be initialized');
  });

  after(async () => {
    if (browser) {
      await browser.close();
      browser = null;
    }
  });

  describe('valid files', () => {
    it('passes minimal accessible file', async () => {
      const results = await analyzeFixture(`${fixturesDir}/valid/minimal.html`);
      assert.deepEqual(
        results.violations,
        [],
        `Expected 0 violations, got: ${results.violations.map((v) => v.id).join(', ')}`,
      );
    });

    it('passes full semantic accessible file', async () => {
      const results = await analyzeFixture(`${fixturesDir}/valid/full-semantic.html`);
      assert.deepEqual(
        results.violations,
        [],
        `Expected 0 violations, got: ${results.violations.map((v) => v.id).join(', ')}`,
      );
    });
  });

  describe('invalid files', () => {
    it('fails on missing form labels', async () => {
      const results = await analyzeFixture(`${fixturesDir}/invalid/pa11y/missing-label.html`);
      assert.ok(results.violations.length > 0, 'Expected missing label to report axe violations');
      const ids = results.violations.map((v) => v.id);
      assert.ok(
        ids.some((id) => /label/i.test(id)),
        `Expected label-related violation, got: ${ids.join(', ')}`,
      );
    });

    it('fails on empty link text', async () => {
      const results = await analyzeFixture(`${fixturesDir}/invalid/pa11y/empty-link.html`);
      assert.ok(results.violations.length > 0, 'Expected empty link to report axe violations');
      const ids = results.violations.map((v) => v.id);
      assert.ok(
        ids.some((id) => /link-name/i.test(id)),
        `Expected link-name violation, got: ${ids.join(', ')}`,
      );
    });
  });
});
