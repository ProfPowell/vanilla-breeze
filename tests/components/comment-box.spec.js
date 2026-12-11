/**
 * comment-box Web Component Behavior Tests
 *
 * Tests upgrade lifecycle, composed markdown-editor input, submit/cancel
 * events, character counter, form association, and reconnect idempotency.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/comment-box-basic.html';

test.describe('comment-box', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('comment-box[data-upgraded]');
  });

  test('upgrades and renders composed editor and submit button', async ({ page }) => {
    const box = page.locator('#top');
    await expect(box).toHaveAttribute('data-upgraded', '');
    await expect(box.locator('markdown-editor')).toBeVisible();
    await expect(box.locator('.comment-box-submit')).toBeVisible();
  });

  test('dispatches comment-box:submit and clears value when not prevented', async ({ page }) => {
    const box = page.locator('#top');
    const textarea = box.locator('textarea');

    const submitted = box.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('comment-box:submit', (e) => resolve({ value: e.detail.value }), { once: true });
    }));

    await textarea.fill('Hello from Playwright');
    await box.locator('.comment-box-submit').click();

    const detail = await submitted;
    expect(detail.value).toBe('Hello from Playwright');
    await expect(textarea).toHaveValue('');
  });

  test('edit mode pre-fills value and dispatches comment-box:cancel', async ({ page }) => {
    const edit = page.locator('#edit');
    const cancelBtn = edit.locator('.comment-box-cancel');
    await expect(cancelBtn).toBeVisible();
    await expect(edit.locator('.comment-box-submit')).toHaveText('Save');

    const cancelled = edit.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('comment-box:cancel', (e) => resolve(e.detail), { once: true });
    }));

    await cancelBtn.click();
    const detail = await cancelled;
    expect(detail.value).toContain('Looks great');
  });

  test('renders character counter and toolbar slot items when configured', async ({ page }) => {
    const limited = page.locator('#limited');
    await expect(limited.locator('.comment-box-counter')).toBeVisible();
    expect(await limited.locator('.comment-box-toolbar button').count()).toBe(2);
  });

  test('participates in parent form submission via FormData', async ({ page }) => {
    const formBox = page.locator('#hostForm comment-box');
    await formBox.locator('textarea').fill('Form associated comment');
    await page.locator('#hostForm button[type="submit"]').click();

    await expect(page.locator('#log')).toContainText('Form associated comment');
  });

  test('reconnect does not duplicate action bar or counter', async ({ page }) => {
    const limited = page.locator('#limited');
    await limited.evaluate((el) => {
      const parent = el.parentElement;
      el.remove();
      parent.appendChild(el);
    });
    await page.waitForSelector('#limited[data-upgraded]');

    expect(await limited.locator('.comment-box-actions').count()).toBe(1);
    expect(await limited.locator('.comment-box-counter').count()).toBe(1);
  });
});
