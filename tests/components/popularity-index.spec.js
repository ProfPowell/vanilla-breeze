/**
 * popularity-index Web Component Behavior Tests
 *
 * Tests graceful degradation when the analytics endpoint is unavailable,
 * ranked list rendering with view formatting and pages.json enrichment,
 * limit/window configuration, empty payloads, and unsafe URL filtering.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/popularity-index.html';

const MOCK_PAGES_META = {
  pages: [
    { url: '/changelog/', title: 'Changelog', provenance: 'human' },
    { url: '/docs/content-management/document-provenance/', title: 'Document Provenance', provenance: 'ai-assisted' },
  ],
};

test.describe('popularity-index', () => {
  test('upgrades cleanly, degrades gracefully on 503, and renders ranked list from sample JSON', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.route(/\/api\/analytics\/popular/, (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
    );
    await page.route('**/pages.json', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_PAGES_META),
      })
    );

    await page.goto(DEMO);
    await page.waitForSelector('popularity-index[data-upgraded]');

    const liveInstance = page.locator('popularity-index').nth(0);
    await expect(liveInstance.locator('.popularity-heading')).toHaveText('Most visited');
    await expect(liveInstance).toHaveAttribute('data-state', 'unavailable');
    await expect(liveInstance).toHaveAttribute('data-error', 'status 503');
    await expect(liveInstance.locator('.popularity-empty')).toContainText('unavailable right now');

    const stubInstance = page.locator('popularity-index').nth(1);
    const items = stubInstance.locator('ol.popularity-list > li');
    await expect(items).toHaveCount(5);

    await expect(items.nth(0).locator('a')).toHaveText('Changelog');
    await expect(items.nth(0)).toContainText(/1\.8k views/i);
    await expect(items.nth(0).locator('.popularity-prov')).toHaveAttribute('data-provenance', 'human');

    await expect(items.nth(2).locator('a')).toHaveText('Document Provenance');
    await expect(items.nth(2)).toContainText('988 views');
    await expect(items.nth(2).locator('.popularity-prov')).toHaveAttribute('data-provenance', 'ai-assisted');

    expect(errors).toEqual([]);
  });

  test('forwards window query parameter and enforces limit attribute', async ({ page }) => {
    const requestedUrls = [];

    await page.route(/\/api\/analytics\/popular/, (route) => {
      requestedUrls.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pages: [
            { url: '/a/', title: 'Alpha', views: 12400 },
            { url: '/b/', title: 'Beta', views: 2500 },
            { url: '/c/', title: 'Gamma', views: 95 },
          ],
        }),
      });
    });

    await page.goto(DEMO);
    await page.waitForSelector('popularity-index[data-upgraded]');

    const liveInstance = page.locator('popularity-index').nth(0);
    await expect(liveInstance.locator('ol.popularity-list > li')).toHaveCount(3);
    await expect(liveInstance.locator('ol.popularity-list > li').nth(0)).toContainText(/12\.4k views/i);
    await expect(liveInstance.locator('ol.popularity-list > li').nth(1)).toContainText(/2\.5k views/i);
    await expect(liveInstance.locator('ol.popularity-list > li').nth(2)).toContainText('95 views');
    expect(requestedUrls.some((u) => u.includes('window=7d'))).toBe(true);

    await page.evaluate(() => {
      const limited = document.createElement('popularity-index');
      limited.id = 'limited-pop';
      limited.setAttribute('analytics-src', '/api/analytics/popular');
      limited.setAttribute('limit', '2');
      document.body.appendChild(limited);
    });

    const limited = page.locator('#limited-pop[data-upgraded]');
    await expect(limited.locator('ol.popularity-list > li')).toHaveCount(2);
  });

  test('renders empty-state message when endpoint returns no pages', async ({ page }) => {
    await page.route(/\/api\/analytics\/popular/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ pages: [] }),
      })
    );

    await page.goto(DEMO);
    await page.waitForSelector('popularity-index[data-upgraded]');

    const liveInstance = page.locator('popularity-index').nth(0);
    await expect(liveInstance).toHaveAttribute('data-state', 'empty');
    await expect(liveInstance.locator('.popularity-empty')).toContainText('Not enough data yet');
  });

  test('drops unsafe URLs instead of rendering dangerous links', async ({ page }) => {
    await page.route(/\/api\/analytics\/popular/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pages: [
            { url: 'javascript:alert(1)', title: 'Bad Link', views: 50 },
            { url: '/safe/', title: 'Safe Link', views: 25 },
          ],
        }),
      })
    );

    await page.goto(DEMO);
    await page.waitForSelector('popularity-index[data-upgraded]');

    const items = page.locator('popularity-index').nth(0).locator('ol.popularity-list > li');
    await expect(items).toHaveCount(1);
    await expect(items.nth(0).locator('a')).toHaveAttribute('href', '/safe/');
    await expect(items.nth(0).locator('a')).toHaveText('Safe Link');
  });
});
