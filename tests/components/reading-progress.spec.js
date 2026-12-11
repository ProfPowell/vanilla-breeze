/**
 * reading-progress Web Component Behavior Tests
 *
 * Tests decorative <progress> creation, SSR <progress> adoption, scroll-driven
 * progress tracking against a data-for target, and reconnect idempotency.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/reading-progress-basic.html';

test.describe('reading-progress', () => {
  test('upgrades cleanly with decorative <progress> bar and adopts pre-rendered <progress>', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(DEMO);
    await page.waitForSelector('reading-progress[data-upgraded]');

    const rp = page.locator('reading-progress').first();
    await expect(rp).toHaveAttribute('data-for', 'article-content');
    await expect(rp).toHaveAttribute('data-position', 'top');

    const progress = rp.locator('progress');
    await expect(progress).toHaveCount(1);
    await expect(progress).toHaveAttribute('max', '100');
    await expect(progress).toHaveAttribute('aria-hidden', 'true');

    // SSR adoption: a pre-rendered <progress> is adopted without duplication
    await page.evaluate(() => {
      const ssr = document.createElement('reading-progress');
      ssr.id = 'ssr-rp';
      ssr.dataset.for = 'article-content';
      const bar = document.createElement('progress');
      bar.max = 100;
      bar.value = 0;
      ssr.appendChild(bar);
      document.body.appendChild(ssr);
    });

    const ssrRp = page.locator('#ssr-rp[data-upgraded]');
    await expect(ssrRp.locator('progress')).toHaveCount(1);
    await expect(ssrRp.locator('progress')).toHaveAttribute('aria-hidden', 'true');

    expect(errors).toEqual([]);
  });

  test('auto-creates decorative <progress> child when mounted empty', async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('reading-progress[data-upgraded]');

    await page.evaluate(() => {
      const el = document.createElement('reading-progress');
      el.id = 'auto-rp';
      el.dataset.for = 'article-content';
      el.dataset.position = 'bottom';
      document.body.appendChild(el);
    });

    const autoRp = page.locator('#auto-rp[data-upgraded]');
    const progress = autoRp.locator('progress');
    await expect(progress).toHaveCount(1);
    await expect(progress).toHaveAttribute('max', '100');
    await expect(progress).toHaveAttribute('aria-hidden', 'true');
  });

  test('tracks scroll progress through data-for target from 0% to 100%', async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('reading-progress[data-upgraded]');

    // Guarantee a deterministic scrollable target across desktop and mobile viewports
    await page.evaluate(() => {
      const article = document.getElementById('article-content');
      if (article) article.style.minHeight = '2400px';
      window.scrollTo(0, 0);
      window.dispatchEvent(new Event('resize'));
    });

    const rp = page.locator('reading-progress').first();
    const progress = rp.locator('progress');

    await expect.poll(async () => progress.evaluate((el) => el.value)).toBe(0);

    // Scroll roughly halfway through the target
    await page.evaluate(() => {
      const article = document.getElementById('article-content');
      const rect = article.getBoundingClientRect();
      const span = rect.height - window.innerHeight;
      window.scrollTo(0, Math.round(span / 2));
    });

    await expect.poll(async () => progress.evaluate((el) => el.value)).toBeGreaterThan(20);
    await expect.poll(async () => progress.evaluate((el) => el.value)).toBeLessThan(95);

    // Scroll to the bottom of the page
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });

    await expect.poll(async () => progress.evaluate((el) => el.value)).toBe(100);
    const cssVar = await rp.evaluate((el) => el.style.getPropertyValue('--vb-reading-progress'));
    expect(Number(cssVar)).toBeCloseTo(1, 2);
  });

  test('reconnects cleanly without duplicating <progress> element', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(DEMO);
    await page.waitForSelector('reading-progress[data-upgraded]');

    const rp = page.locator('reading-progress').first();
    await rp.evaluate((el) => {
      const parent = el.parentElement;
      el.remove();
      parent.prepend(el);
    });
    await page.waitForSelector('reading-progress[data-upgraded]');

    await expect(rp.locator('progress')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});
