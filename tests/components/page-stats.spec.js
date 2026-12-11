/**
 * page-stats Web Component Behavior Tests
 *
 * Tests CSR reading time and word count computation, custom WPM and
 * last-modified formatting, SSR <dl> adoption, and missing-target handling.
 */

import { test, expect } from 'playwright/test';

const BASIC_DEMO = '/docs/examples/demos/page-stats-basic.html';
const SSR_DEMO = '/docs/examples/demos/page-stats-ssr.html';

test.describe('page-stats', () => {
  test('upgrades cleanly in CSR mode and renders reading time and word count', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(BASIC_DEMO);
    await page.waitForSelector('page-stats[data-upgraded]');

    const stats = page.locator('page-stats').first();
    const list = stats.locator('dl.page-stats-list');
    await expect(list).toBeVisible();

    const items = list.locator(':scope > div');
    await expect(items).toHaveCount(2);

    await expect(items.nth(0).locator('dt')).toHaveText('Reading time');
    const timeEl = items.nth(0).locator('dd time');
    await expect(timeEl).toHaveAttribute('datetime', /^PT\d+M$/);
    await expect(timeEl).toContainText(/\d+ min read/);

    await expect(items.nth(1).locator('dt')).toHaveText('Word count');
    await expect(items.nth(1).locator('dd')).toContainText(/\d+ words/);

    expect(errors).toEqual([]);
  });

  test('respects custom data-wpm and data-show including last-modified', async ({ page }) => {
    await page.goto(BASIC_DEMO);
    await page.waitForSelector('page-stats[data-upgraded]');

    await page.evaluate(() => {
      const meta = document.createElement('meta');
      meta.name = 'last-modified';
      meta.content = '2020-01-15T00:00:00Z';
      document.head.appendChild(meta);

      const el = document.createElement('page-stats');
      el.id = 'custom-stats';
      el.dataset.for = 'article-content';
      el.dataset.wpm = '50';
      el.dataset.show = 'reading-time,word-count,last-modified';
      document.body.prepend(el);
    });

    const custom = page.locator('#custom-stats[data-upgraded]');
    await expect(custom).toBeVisible();
    const customItems = custom.locator('dl.page-stats-list > div');
    await expect(customItems).toHaveCount(3);

    const slowMinutes = await customItems.nth(0).locator('time').getAttribute('datetime');
    const defaultMinutes = await page.locator('header page-stats time').getAttribute('datetime');
    const slowVal = parseInt(slowMinutes.replace(/\D/g, ''), 10);
    const defaultVal = parseInt(defaultMinutes.replace(/\D/g, ''), 10);
    expect(slowVal).toBeGreaterThan(defaultVal);

    const modifiedTime = customItems.nth(2).locator('time');
    await expect(modifiedTime).toHaveAttribute('datetime', '2020-01-15T00:00:00Z');
    await expect(modifiedTime).toContainText(/ago/);
  });

  test('adopts pre-rendered SSR <dl> markup without replacing or duplicating it', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(SSR_DEMO);
    await page.waitForSelector('page-stats[data-upgraded]');

    const stats = page.locator('page-stats').first();
    await expect(stats.locator('dl.page-stats-list')).toHaveCount(1);
    await expect(stats.locator('time')).toHaveAttribute('datetime', 'PT3M');
    await expect(stats.locator('time')).toHaveText('3 min read');
    await expect(stats).toContainText('680 words');

    expect(errors).toEqual([]);
  });

  test('handles missing data-for target gracefully without errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(BASIC_DEMO);
    await page.waitForSelector('page-stats[data-upgraded]');

    await page.evaluate(() => {
      const el = document.createElement('page-stats');
      el.id = 'missing-target';
      el.dataset.for = 'does-not-exist';
      document.body.appendChild(el);
    });

    const missing = page.locator('#missing-target[data-upgraded]');
    await expect(missing).toHaveCount(1);
    await expect(missing.locator('dl')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
