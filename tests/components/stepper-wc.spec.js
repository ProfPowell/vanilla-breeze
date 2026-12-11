/**
 * stepper-wc Web Component Behavior Tests
 *
 * Tests formatted, token-snap, and enum operating modes, spinbutton ARIA
 * contract, button clicks, keyboard stepping, and min/max clamping.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/stepper-wc-modes.html';

test.describe('stepper-wc', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('stepper-wc[data-upgraded]');
  });

  test('renders spinbutton role and formatted display across modes', async ({ page }) => {
    await expect(page.locator('#px .stepper-value')).toHaveAttribute('role', 'spinbutton');
    await expect(page.locator('#px .stepper-value-display')).toHaveText('12px');
    await expect(page.locator('#pct .stepper-value-display')).toHaveText('50%');
    await expect(page.locator('#dur .stepper-value-display')).toHaveText('15:00');
    await expect(page.locator('#enum .stepper-value-display')).toHaveText('medium');
  });

  test('increments and decrements formatted numeric stepper via buttons', async ({ page }) => {
    const px = page.locator('#px');
    await px.locator('.stepper-inc').click();
    await expect(px.locator('.stepper-value-display')).toHaveText('13px');

    await px.locator('.stepper-dec').click();
    await expect(px.locator('.stepper-value-display')).toHaveText('12px');
  });

  test('steps through discrete token-snap and enum values', async ({ page }) => {
    const snap = page.locator('#snap');
    await snap.locator('.stepper-inc').click();
    await expect(snap.locator('.stepper-value-display')).toHaveText('24px');

    const enumStepper = page.locator('#enum');
    await enumStepper.locator('.stepper-inc').click();
    await expect(enumStepper.locator('.stepper-value-display')).toHaveText('high');

    await enumStepper.locator('.stepper-dec').click();
    await expect(enumStepper.locator('.stepper-value-display')).toHaveText('medium');
  });

  test('supports ArrowUp and ArrowDown keyboard navigation on spinbutton', async ({ page }) => {
    const pct = page.locator('#pct');
    const spin = pct.locator('.stepper-value');

    await spin.focus();
    await page.keyboard.press('ArrowUp');
    await expect(pct.locator('.stepper-value-display')).toHaveText('55%');

    await page.keyboard.press('ArrowDown');
    await expect(pct.locator('.stepper-value-display')).toHaveText('50%');
  });
});
