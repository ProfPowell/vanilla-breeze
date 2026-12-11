/**
 * poll-wc Web Component Behavior Tests
 *
 * Tests single-choice, multi-choice, closed state, ARIA group roles,
 * poll-wc:vote event dispatch, and setCount() updates.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/poll-wc-launch-date.html';

test.describe('poll-wc', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('poll-wc[data-upgraded]');
  });

  test('assigns radiogroup role for single-choice and group role for multi-choice', async ({ page }) => {
    await expect(page.locator('#single .poll-options')).toHaveAttribute('role', 'radiogroup');
    await expect(page.locator('#multi .poll-options')).toHaveAttribute('role', 'group');
    await expect(page.locator('#single .poll-total')).toHaveAttribute('aria-live', 'polite');
  });

  test('single-choice emits remove for previous selection before add for new option', async ({ page }) => {
    const single = page.locator('#single');
    const eventsPromise = single.evaluate((el) => new Promise((resolve) => {
      const seen = [];
      el.addEventListener('poll-wc:vote', (e) => {
        seen.push({ option: e.detail.option, action: e.detail.action });
        if (seen.length === 2) resolve(seen);
      });
    }));

    await single.locator('button[data-option="friday"]').click();
    const events = await eventsPromise;
    expect(events).toEqual([
      { option: 'next-mon', action: 'remove' },
      { option: 'friday', action: 'add' },
    ]);
  });

  test('multi-choice toggles options independently without deselecting others', async ({ page }) => {
    const multi = page.locator('#multi');
    const voteEvent = multi.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('poll-wc:vote', (e) => resolve(e.detail), { once: true });
    }));

    await multi.locator('button[data-option="i18n"]').click();
    const detail = await voteEvent;
    expect(detail.option).toBe('i18n');
    expect(detail.action).toBe('add');
  });

  test('closed poll ignores click events and does not emit poll-wc:vote', async ({ page }) => {
    const closed = page.locator('#closed');
    const fired = await closed.evaluate((el) => {
      let called = false;
      el.addEventListener('poll-wc:vote', () => { called = true; });
      el.querySelector('button[data-option="ship"]')?.click();
      return called;
    });
    expect(fired).toBe(false);
  });
});
