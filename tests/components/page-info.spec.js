/**
 * page-info Web Component Behavior Tests
 *
 * Tests auto-mode metadata rendering from <meta> tags, trust badge state,
 * expandable disclosure panel, and reading time computation.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/page-info-minimal.html';

test.describe('page-info', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('page-info[data-upgraded]');
  });

  test('auto mode renders disclosure summary from document <meta> tags', async ({ page }) => {
    const info = page.locator('page-info').first();
    const details = info.locator('details');
    await expect(details).toBeVisible();
    await expect(details.locator('summary')).toContainText('Thomas A. Powell');
  });

  test('sets declared trust badge when provenance metadata is present', async ({ page }) => {
    const badge = page.locator('page-info .page-info-badge').first();
    await expect(badge).toHaveAttribute('data-trust', 'declared');
  });

  test('toggles disclosure panel open and closed on summary click', async ({ page }) => {
    const details = page.locator('page-info details').first();
    const summary = details.locator('summary');

    await summary.click();
    await expect(details).toHaveAttribute('open', '');

    await summary.click();
    await expect(details).not.toHaveAttribute('open');
  });
});
