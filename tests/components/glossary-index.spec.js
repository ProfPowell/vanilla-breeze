/**
 * glossary-index Web Component Behavior Tests
 *
 * Tests search input injection and accessibility, live term/definition/section
 * filtering, zero-match and clear recovery, case-insensitive matching, and
 * default placeholder fallback.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/glossary.html';

test.describe('glossary-index', () => {
  /** @type {Error[]} */
  let errors;

  test.beforeEach(async ({ page }) => {
    errors = [];
    page.on('pageerror', (err) => errors.push(err));
    await page.goto(DEMO);
    await page.waitForSelector('glossary-index[data-upgraded]');
  });

  test('upgrades cleanly and injects accessible search input alongside glossary sections', async ({ page }) => {
    const glossary = page.locator('glossary-index').first();
    await expect(glossary).toHaveAttribute('data-upgraded', '');

    const search = glossary.locator('search.glossary-search input[type="search"]');
    await expect(search).toBeVisible();
    await expect(search).toHaveAttribute('placeholder', 'Filter terms...');
    await expect(search).toHaveAttribute('aria-label', 'Filter glossary terms');

    await expect(glossary.locator('.glossary-section')).toHaveCount(7);
    await expect(glossary.locator('.glossary-jump a')).toHaveCount(7);
    expect(errors).toEqual([]);
  });

  test('filters matching terms, hides sibling terms and non-matching sections live', async ({ page }) => {
    const glossary = page.locator('glossary-index').first();
    const search = glossary.locator('search.glossary-search input[type="search"]');

    await search.fill('provenance');

    await expect(glossary.locator('#glossary-p')).toBeVisible();
    await expect(glossary.locator('#term-provenance')).toBeVisible();
    await expect(glossary.locator('#term-provenance + dd')).toBeVisible();

    await expect(glossary.locator('#term-progressive-enhancement')).toBeHidden();
    await expect(glossary.locator('#term-progressive-enhancement + dd')).toBeHidden();

    await expect(glossary.locator('#glossary-a')).toBeHidden();
    await expect(glossary.locator('#glossary-c')).toBeHidden();
    await expect(glossary.locator('#glossary-w')).toBeHidden();
  });

  test('hides all sections on zero-match query and restores all sections when cleared', async ({ page }) => {
    const glossary = page.locator('glossary-index').first();
    const search = glossary.locator('search.glossary-search input[type="search"]');

    await search.fill('zzzz-no-such-term');
    await expect(glossary.locator('.glossary-section:not([hidden])')).toHaveCount(0);
    await expect(glossary.locator('#glossary-a')).toBeHidden();

    await search.fill('');
    await expect(glossary.locator('.glossary-section:not([hidden])')).toHaveCount(7);
    await expect(glossary.locator('#term-progressive-enhancement')).toBeVisible();
    await expect(glossary.locator('#term-provenance')).toBeVisible();
  });

  test('matches terms case-insensitively and uses default placeholder when omitted', async ({ page }) => {
    const glossary = page.locator('glossary-index').first();
    await glossary.locator('search.glossary-search input[type="search"]').fill('HTML-FIRST');

    await expect(glossary.locator('#glossary-h')).toBeVisible();
    await expect(glossary.locator('#term-html-first')).toBeVisible();
    await expect(glossary.locator('#glossary-a')).toBeHidden();

    await page.evaluate(() => {
      const el = document.createElement('glossary-index');
      el.id = 'default-placeholder-glossary';
      el.innerHTML = '<section class="glossary-section" id="glossary-z"><dl><dt>Zero</dt><dd>Nil</dd></dl></section>';
      document.body.appendChild(el);
    });

    const dynamicGlossary = page.locator('#default-placeholder-glossary');
    await expect(dynamicGlossary).toHaveAttribute('data-upgraded', '');
    await expect(dynamicGlossary.locator('search.glossary-search input[type="search"]')).toHaveAttribute('placeholder', 'Filter terms…');
    expect(errors).toEqual([]);
  });
});
