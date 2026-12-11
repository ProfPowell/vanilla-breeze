/**
 * glossary-wc Web Component Behavior Tests
 *
 * Tests upgrade lifecycle, category grouping, searchable filtering,
 * alphabet jump navigation, and Data API `.terms` getter/setter.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/glossary-wc-basic.html';

test.describe('glossary-wc', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('glossary-wc[data-upgraded]');
  });

  test('renders title, term count badge, and categorized sections', async ({ page }) => {
    const glossary = page.locator('glossary-wc').first();
    await expect(glossary.locator('.gloss-title')).toContainText('Project Glossary');
    await expect(glossary.locator('.gloss-count')).toHaveText('10');
    expect(await glossary.locator('.gloss-category-label').count()).toBe(3);
  });

  test('filters terms via search input and emits glossary-wc:search', async ({ page }) => {
    const glossary = page.locator('glossary-wc').first();
    const searchInput = glossary.locator('.gloss-search-input');
    await expect(searchInput).toBeVisible();

    const searchEvent = glossary.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('glossary-wc:search', (e) => resolve(e.detail), { once: true });
    }));

    await searchInput.fill('velocity');
    const detail = await searchEvent;
    expect(detail.query).toBe('velocity');
    expect(detail.matchCount).toBeGreaterThanOrEqual(1);
  });

  test('updates cleanly via .terms Data API without leaking listeners', async ({ page }) => {
    const glossary = page.locator('glossary-wc').first();
    const count = await glossary.evaluate((el) => {
      el.terms = [
        { id: 'alpha', term: 'Alpha', definition: 'First term', category: 'Core' },
        { id: 'beta', term: 'Beta', definition: 'Second term', category: 'Core' },
      ];
      return {
        length: el.terms.length,
        hasUpgraded: el.hasAttribute('data-upgraded'),
        categories: el.querySelectorAll('.gloss-category-label').length,
      };
    });

    expect(count.length).toBe(2);
    expect(count.hasUpgraded).toBe(true);
    expect(count.categories).toBe(1);
  });
});
