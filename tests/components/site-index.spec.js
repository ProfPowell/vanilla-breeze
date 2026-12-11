/**
 * site-index Web Component Behavior Tests
 *
 * Tests search controls landmark and A-Z jump nav generation, term count
 * badges, per-letter display limit expand/collapse, all vs topic-only search
 * filtering, and JSON src loading with URL sanitization.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/site-index.html';

test.describe('site-index', () => {
  test('upgrades cleanly with search controls, A-Z jump nav, and term count badges', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(DEMO);
    await page.waitForSelector('site-index[data-upgraded]');

    const index = page.locator('site-index').first();

    // Search controls landmark with filter input and live result status
    const controls = index.locator('search[data-index-controls]');
    await expect(controls).toHaveAttribute('aria-label', 'Filter the index');
    await expect(controls.locator('input[data-index-search]')).toHaveAttribute('placeholder', 'Filter index...');
    await expect(controls.locator('output[data-index-status]')).toHaveAttribute('role', 'status');

    // A-Z jump nav (letters="all" => 26 letters: active links for present, data-empty spans for absent)
    const jumpNav = index.locator('nav.index-jump');
    await expect(jumpNav).toHaveAttribute('aria-label', 'Jump to letter');
    await expect(jumpNav.locator('ol > li')).toHaveCount(26);
    await expect(jumpNav.locator('a[href="#index-a"]')).toHaveText('A');
    await expect(jumpNav.locator('span[data-empty]', { hasText: 'E' })).toHaveCount(1);

    // Term count badge on section h2
    await expect(index.locator('#index-a h2 .index-count')).toHaveText('4 terms');

    expect(errors).toEqual([]);
  });

  test('enforces display limit with overflow hiding and Show more / Show less toggle', async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('site-index[data-upgraded]');

    const sectionA = page.locator('#index-a');
    const overflowItem = sectionA.locator('li[data-index-overflow]');
    const expandBtn = sectionA.locator('button[data-index-expand]');

    await expect(overflowItem).toHaveCount(1);
    await expect(overflowItem).toBeHidden();
    await expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(expandBtn).toHaveText('Show 1 more');

    await expandBtn.click();
    await expect(overflowItem).toBeVisible();
    await expect(expandBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(expandBtn).toHaveText('Show less');

    await expandBtn.click();
    await expect(overflowItem).toBeHidden();
    await expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(expandBtn).toHaveText('Show 1 more');
  });

  test('filters terms and references by default and respects filter="topic" mode', async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('site-index[data-upgraded]');

    const index = page.locator('site-index').first();
    const search = index.locator('input[data-index-search]');
    const status = index.locator('output[data-index-status]');

    // Term match: "typography" lives in #index-t
    await search.fill('typography');
    await expect(index.locator('#index-t')).toBeVisible();
    await expect(index.locator('#index-a')).toBeHidden();
    await expect(index.locator('.index-jump a[href="#index-a"]')).toHaveAttribute('aria-disabled', 'true');
    await expect(status).toHaveText('1 term matches');

    // Reference-only match: "Colour contrast" is a ref link under "accessibility" in #index-a (matched by default filter="all")
    await search.fill('Colour contrast');
    await expect(index.locator('#index-a')).toBeVisible();
    await expect(index.locator('#index-t')).toBeHidden();

    // Switching to filter="topic" restricts matching to term names only
    await index.evaluate((el) => el.setAttribute('filter', 'topic'));
    await search.fill('Colour contrast');
    await expect(index.locator('#index-a')).toBeHidden();
    await expect(status).toHaveText('No matches');

    // Clearing search restores sections
    await search.fill('');
    await expect(index.locator('#index-t')).toBeVisible();
    await expect(index.locator('#index-a')).toBeVisible();
  });

  test('loads JSON data from src attribute and sanitizes unsafe hrefs', async ({ page }) => {
    await page.route('**/mock-index.json', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            term: 'zebra',
            refs: [
              { label: 'Safe Ref', href: '/docs/zebra/', type: 'guide' },
              { label: 'Unsafe Ref', href: 'javascript:alert(1)' },
            ],
          },
        ]),
      })
    );

    await page.goto(DEMO);
    await page.waitForSelector('site-index[data-upgraded]');

    await page.evaluate(() => {
      const el = document.createElement('site-index');
      el.id = 'json-index';
      el.setAttribute('src', '/mock-index.json');
      document.body.appendChild(el);
    });

    const jsonIndex = page.locator('#json-index[data-upgraded]');
    await expect(jsonIndex.locator('#index-z .index-term')).toHaveText('zebra');
    const refs = jsonIndex.locator('#index-z .index-refs > li');
    await expect(refs).toHaveCount(2);
    await expect(refs.nth(0).locator('a')).toHaveAttribute('href', '/docs/zebra/');
    await expect(refs.nth(1).locator('a')).toHaveCount(0);
    await expect(refs.nth(1)).toHaveText('Unsafe Ref');
  });
});
