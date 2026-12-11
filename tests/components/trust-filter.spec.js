/**
 * trust-filter Web Component Behavior Tests
 *
 * Tests provenance/review/status/signed filter UI generation, OR-within /
 * AND-across dimension filtering, trust-filter:change events, form reset,
 * and fetch error handling.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/trust-filter.html';

const MOCK_PAGES = {
  pages: [
    {
      url: '/guide/',
      title: 'HTML Guide',
      provenance: 'human',
      review: 'editor-reviewed',
      status: 'published',
      signed: true,
    },
    {
      url: '/ai-notes/',
      title: 'AI Notes',
      provenance: 'ai-assisted',
      review: 'editor-reviewed',
      status: 'published',
      signed: false,
    },
    {
      url: '/draft-spec/',
      title: 'Draft Spec',
      provenance: 'ai-assisted human',
      review: 'peer-reviewed',
      status: 'draft',
      signed: false,
    },
    {
      url: '/legacy/',
      title: 'Legacy Doc',
      provenance: 'ai-generated',
      review: 'unreviewed',
      status: 'deprecated',
      signed: true,
    },
  ],
};

test.describe('trust-filter', () => {
  test('upgrades cleanly and renders filter fieldsets, live output, and initial results', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.route('**/*pages.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_PAGES) })
    );

    await page.goto(DEMO);
    await page.waitForSelector('trust-filter[data-upgraded]');

    const filter = page.locator('trust-filter').first();
    const form = filter.locator('form[data-trust-filter-controls]');
    await expect(form).toHaveAttribute('aria-label', 'Filter pages');
    await expect(form.locator('fieldset[data-dim="provenance"]')).toBeVisible();
    await expect(form.locator('fieldset[data-dim="review"]')).toBeVisible();
    await expect(form.locator('fieldset[data-dim="status"]')).toBeVisible();
    await expect(form.locator('fieldset[data-dim="signed"]')).toBeVisible();

    const count = filter.locator('output[data-trust-filter-count]');
    await expect(count).toHaveAttribute('aria-live', 'polite');
    await expect(count).toHaveText('4 of 4 pages');
    await expect(filter.locator('ul[data-trust-filter-results] > li')).toHaveCount(4);

    expect(errors).toEqual([]);
  });

  test('combines chips with OR within a dimension and AND across dimensions, emitting trust-filter:change', async ({ page }) => {
    await page.route('**/*pages.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_PAGES) })
    );

    await page.goto(DEMO);
    await page.waitForSelector('trust-filter[data-upgraded]');

    const filter = page.locator('trust-filter').first();
    const count = filter.locator('output[data-trust-filter-count]');
    const items = filter.locator('ul[data-trust-filter-results] > li');

    await expect(count).toHaveText('4 of 4 pages');

    // Space-composable provenance: "human" matches HTML Guide ("human") and Draft Spec ("ai-assisted human")
    await filter.locator('input[data-dim="provenance"][value="human"]').check();
    await expect(count).toHaveText('2 of 4 pages');
    await expect(items).toHaveCount(2);

    // OR within provenance: adding "ai-generated" also includes Legacy Doc => 3 of 4
    await filter.locator('input[data-dim="provenance"][value="ai-generated"]').check();
    await expect(count).toHaveText('3 of 4 pages');

    // AND across dimensions: adding review="editor-reviewed" narrows to HTML Guide only => 1 of 4
    const eventPromise = filter.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('trust-filter:change', (e) => resolve(e.detail), { once: true });
    }));
    await filter.locator('input[data-dim="review"][value="editor-reviewed"]').check();

    const detail = await eventPromise;
    expect(detail.count).toBe(1);
    expect(detail.selected.review).toEqual(['editor-reviewed']);
    await expect(count).toHaveText('1 of 4 pages');
    await expect(items).toHaveCount(1);
    await expect(items.first().locator('a')).toHaveText('HTML Guide');
  });

  test('filters by signed status and clears all filters on reset', async ({ page }) => {
    await page.route('**/*pages.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_PAGES) })
    );

    await page.goto(DEMO);
    await page.waitForSelector('trust-filter[data-upgraded]');

    const filter = page.locator('trust-filter').first();
    const count = filter.locator('output[data-trust-filter-count]');
    await expect(count).toHaveText('4 of 4 pages');

    await filter.locator('input[data-dim="signed"][value="yes"]').check();
    await expect(count).toHaveText('2 of 4 pages');
    await expect(filter.locator('.trust-filter-signature')).toHaveCount(2);

    await filter.locator('button[type="reset"]').click();
    await expect(count).toHaveText('4 of 4 pages');
    await expect(filter.locator('input[type="checkbox"]:checked')).toHaveCount(0);
  });

  test('renders error state when pages.json fails to load', async ({ page }) => {
    await page.route('**/*pages.json', (route) =>
      route.fulfill({ status: 500, contentType: 'text/plain', body: 'Error' })
    );

    await page.goto(DEMO);
    await page.waitForSelector('trust-filter[data-upgraded]');

    const errorEl = page.locator('trust-filter p[data-trust-filter-error]');
    await expect(errorEl).toBeVisible();
    await expect(errorEl).toHaveText('Pages could not be loaded.');
  });
});
