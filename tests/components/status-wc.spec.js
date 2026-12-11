/**
 * status-wc Web Component Behavior Tests
 *
 * Tests indicator DOM structure (.status-dot + .status-label), default live
 * region ARIA semantics, data-live="off" suppression, variant mutation and
 * status-wc:change event, and reconnect idempotency.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/status-wc-variants.html';

test.describe('status-wc', () => {
  test('upgrades cleanly with dot, label, and default status live-region ARIA', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(DEMO);
    await page.waitForSelector('status-wc[data-upgraded]');

    const live = page.locator('status-wc[data-variant="live"]').first();
    await expect(live).toHaveAttribute('role', 'status');
    await expect(live).toHaveAttribute('aria-live', 'polite');

    const dot = live.locator(':scope > .status-dot');
    const label = live.locator(':scope > .status-label');
    await expect(dot).toHaveCount(1);
    await expect(dot).toHaveAttribute('aria-hidden', 'true');
    await expect(label).toHaveCount(1);
    await expect(label).toHaveText('Live');

    const bare = page.locator('status-wc[data-position="only"]').first();
    await expect(bare).toHaveAttribute('aria-label', 'Online (bare dot)');
    await expect(bare.locator(':scope > .status-dot')).toHaveCount(1);

    expect(errors).toEqual([]);
  });

  test('mutating variant updates data-variant and emits status-wc:change', async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('status-wc[data-upgraded]');

    const status = page.locator('status-wc', { hasText: 'Available' }).first();
    await expect(status).toHaveAttribute('data-variant', 'online');
    const changePromise = status.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('status-wc:change', (e) => resolve(e.detail), { once: true });
    }));

    await status.evaluate((el) => {
      el.variant = 'busy';
    });

    const detail = await changePromise;
    expect(detail).toEqual({ variant: 'busy', previousVariant: 'online' });
    await expect(status).toHaveAttribute('data-variant', 'busy');
    expect(await status.evaluate((el) => el.variant)).toBe('busy');
  });

  test('data-live="off" removes live-region attributes and restores them when cleared', async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('status-wc[data-upgraded]');

    const status = page.locator('status-wc[data-variant="live"]').first();
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toHaveAttribute('aria-live', 'polite');

    await status.evaluate((el) => el.setAttribute('data-live', 'off'));
    await expect(status).not.toHaveAttribute('role');
    await expect(status).not.toHaveAttribute('aria-live');

    await status.evaluate((el) => el.removeAttribute('data-live'));
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toHaveAttribute('aria-live', 'polite');
  });

  test('reconnect is idempotent and does not duplicate dot or wrap label', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(DEMO);
    await page.waitForSelector('status-wc[data-upgraded]');

    const status = page.locator('status-wc[data-variant="running"]').first();
    await expect(status.locator(':scope > .status-label')).toHaveText('Healthy');

    for (let i = 0; i < 2; i++) {
      await status.evaluate((el) => {
        const parent = el.parentElement;
        el.remove();
        parent.appendChild(el);
      });
    }
    await expect(status).toHaveAttribute('data-upgraded', '');

    await expect(status.locator('.status-dot')).toHaveCount(1);
    await expect(status.locator('.status-label')).toHaveCount(1);
    await expect(status.locator(':scope > .status-label')).toHaveText('Healthy');
    expect(errors).toEqual([]);
  });
});
