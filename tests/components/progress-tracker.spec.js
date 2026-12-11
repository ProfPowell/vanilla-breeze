/**
 * progress-tracker Web Component Behavior Tests
 *
 * Tests step status computation (complete/current/upcoming/error),
 * aria-current="step", clickable step navigation, and progress-tracker:step events.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/progress-tracker-wizard.html';

test.describe('progress-tracker', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('progress-tracker[data-upgraded]');
  });

  test('labels ordered list and computes complete/current/upcoming step statuses', async ({ page }) => {
    const wizard = page.locator('#wizard');
    await expect(wizard.locator(':scope > ol')).toHaveAttribute('aria-label', 'Sign-up progress');
    await expect(wizard.locator('li[data-step="account"]')).toHaveAttribute('data-status', 'complete');
    await expect(wizard.locator('li[data-step="profile"]')).toHaveAttribute('data-status', 'current');
    await expect(wizard.locator('li[data-step="profile"]')).toHaveAttribute('aria-current', 'step');
    await expect(wizard.locator('li[data-step="prefs"]')).toHaveAttribute('data-status', 'upcoming');
  });

  test('marks explicit data-error step with error status', async ({ page }) => {
    const errorTracker = page.locator('progress-tracker').nth(1);
    const errorStep = errorTracker.locator('li[data-step="2"]');
    await expect(errorStep).toHaveAttribute('data-status', 'error');
    await expect(errorStep.locator('.pt-circle')).toHaveText('!');
  });

  test('advancing step via Next button updates data-current and fires progress-tracker:step', async ({ page }) => {
    const wizard = page.locator('#wizard');
    const stepEvent = wizard.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('progress-tracker:step', (e) => resolve(e.detail), { once: true });
    }));

    await page.locator('#next').click();
    const detail = await stepEvent;
    expect(detail.step).toBe('prefs');
    expect(detail.previousStep).toBe('profile');
    await expect(wizard.locator('li[data-step="prefs"]')).toHaveAttribute('aria-current', 'step');
    await expect(page.locator('#readout')).toHaveText('Step 3 of 4');
  });

  test('clicking a completed step navigates back when data-clickable is set', async ({ page }) => {
    const wizard = page.locator('#wizard');
    await wizard.locator('li[data-step="account"]').click();
    await expect(wizard).toHaveAttribute('data-current', 'account');
    await expect(wizard.locator('li[data-step="account"]')).toHaveAttribute('aria-current', 'step');
  });
});
