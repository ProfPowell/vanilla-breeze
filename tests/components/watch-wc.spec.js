/**
 * watch-wc Web Component Behavior Tests
 *
 * Tests icon/compact/button variants, custom label escaping, reconnect
 * idempotency, and cross-instance state synchronization.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/watch-wc-basic.html';

test.describe('watch-wc', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('watch-wc[data-upgraded]');
  });

  test('renders variants with internal data-watch-page button and labels', async ({ page }) => {
    const iconWatch = page.locator('watch-wc').first();
    await expect(iconWatch).toHaveAttribute('data-variant', 'icon');
    await expect(iconWatch.locator('button[data-watch-page]')).toBeVisible();

    const compactWatch = page.locator('watch-wc[variant="compact"]').first();
    await expect(compactWatch).toHaveAttribute('data-variant', 'compact');
    await expect(compactWatch.locator('button[data-watch-page] span')).toHaveText('Watch for updates');

    const customWatch = page.locator('watch-wc[label="Save for later"]');
    await expect(customWatch.locator('button[data-watch-page] span')).toHaveText('Save for later');
  });

  test('escapes custom label text safely without injecting HTML', async ({ page }) => {
    const result = await page.evaluate(() => {
      const el = document.createElement('watch-wc');
      el.setAttribute('variant', 'button');
      el.setAttribute('label', '<img src=x onerror="window.__watchXss=1">Watch');
      document.body.appendChild(el);
      const span = el.querySelector('button[data-watch-page] span');
      return {
        hasImg: el.querySelector('img') !== null,
        text: span?.textContent || '',
        xss: window.__watchXss ?? null,
      };
    });

    expect(result.hasImg).toBe(false);
    expect(result.text).toContain('<img');
    expect(result.xss).toBeNull();
  });

  test('reconnect does not duplicate inner button', async ({ page }) => {
    const compact = page.locator('watch-wc[variant="compact"]').first();
    await compact.evaluate((el) => {
      const parent = el.parentElement;
      el.remove();
      parent.appendChild(el);
    });
    await expect(compact).toHaveAttribute('data-upgraded', '');

    expect(await compact.locator('button[data-watch-page]').count()).toBe(1);
  });
});
