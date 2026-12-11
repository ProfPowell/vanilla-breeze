/**
 * page-tools Web Component Behavior Tests
 *
 * Tests toolbar ARIA semantics, orientation resolution, auto-discovered tools,
 * responsive FAB + native popover collapse/expand, and reconnect cleanup.
 */

import { test, expect } from 'playwright/test';

const BASIC_DEMO = '/docs/examples/demos/page-tools-basic.html';
const MOBILE_DEMO = '/docs/examples/demos/page-tools-mobile.html';

test.describe('page-tools', () => {
  test('upgrades cleanly with toolbar semantics and auto-discovers child tools', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(BASIC_DEMO);
    await page.waitForSelector('page-tools[data-upgraded]');

    const tools = page.locator('page-tools').first();
    await expect(tools).toHaveAttribute('role', 'toolbar');
    await expect(tools).toHaveAttribute('aria-label', 'Page tools');
    await expect(tools).toHaveAttribute('data-resolved-orientation', 'horizontal');

    const toolTags = await tools.evaluate((el) => el.tools.map((c) => c.localName));
    expect(toolTags).toEqual(['page-stats', 'print-page', 'share-wc']);

    expect(errors).toEqual([]);
  });

  test('keeps tools inline and FAB hidden above data-breakpoint', async ({ page }) => {
    await page.goto(BASIC_DEMO);
    await page.waitForSelector('page-tools[data-upgraded]');

    const tools = page.locator('page-tools').first();
    await expect(tools).not.toHaveAttribute('data-collapsed');
    await expect(tools.locator('.page-tools-fab')).toBeHidden();
    await expect(tools.locator(':scope > page-stats')).toHaveCount(1);
    await expect(tools.locator(':scope > print-page')).toHaveCount(1);
    await expect(tools.locator(':scope > share-wc')).toHaveCount(1);
  });

  test('collapses tools into FAB and native popover below data-breakpoint', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 600, height: 720 });
    await page.goto(MOBILE_DEMO);
    await page.waitForSelector('page-tools[data-upgraded]');

    const tools = page.locator('page-tools').first();
    await expect(tools).toHaveAttribute('data-collapsed', '');

    const fab = tools.locator('button.page-tools-fab');
    const popover = tools.locator('section.page-tools-popover[popover]');
    await expect(fab).toBeVisible();
    await expect(fab).toHaveAttribute('aria-label', 'Article tools');

    const popoverId = await popover.getAttribute('id');
    await expect(fab).toHaveAttribute('popovertarget', popoverId);
    await expect(popover.locator('page-stats')).toHaveCount(1);
    await expect(popover.locator('print-page')).toHaveCount(1);
    await expect(popover.locator('share-wc')).toHaveCount(1);

    expect(await popover.evaluate((el) => el.matches(':popover-open'))).toBe(false);
    await fab.click();
    await expect.poll(() => popover.evaluate((el) => el.matches(':popover-open'))).toBe(true);

    await page.keyboard.press('Escape');
    await expect.poll(() => popover.evaluate((el) => el.matches(':popover-open'))).toBe(false);
    expect(errors).toEqual([]);
  });

  test('expands tools back out of popover when viewport grows past breakpoint and cleans up on reconnect', async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 720 });
    await page.goto(MOBILE_DEMO);
    await page.waitForSelector('page-tools[data-upgraded]');

    const tools = page.locator('page-tools').first();
    await expect(tools).toHaveAttribute('data-collapsed', '');

    await page.setViewportSize({ width: 1400, height: 720 });
    await expect(tools).not.toHaveAttribute('data-collapsed');
    await expect(tools.locator('.page-tools-fab')).toBeHidden();
    await expect(tools.locator(':scope > page-stats')).toHaveCount(1);

    await tools.evaluate((el) => {
      const parent = el.parentElement;
      el.remove();
      parent.prepend(el);
    });
    await page.waitForSelector('page-tools[data-upgraded]');

    await expect(tools.locator('.page-tools-fab')).toHaveCount(1);
    await expect(tools.locator('.page-tools-popover')).toHaveCount(1);
  });
});
