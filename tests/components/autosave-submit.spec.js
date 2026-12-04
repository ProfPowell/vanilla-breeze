/**
 * data-autosave: when a submission deletes the draft, and when it must not.
 * Tests the working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { loadForm } from '../support/form-page.js';

const KEY = 'vb:autosave:draft-test';
const READY = 'form[data-autosave-init]';
const draft = (page) => page.evaluate((key) => localStorage.getItem(key), KEY);

const FORM = (attrs, extra = '') => `<form data-autosave="draft-test" ${attrs}>
  <label for="note">Note</label><textarea id="note" name="note"></textarea>${extra}
  <button type="submit" id="go">Send</button>
</form>`;
const FETCH = (action) => `data-validate data-submit="fetch" action="${action}" method="post"`;

async function typeNote(page, text = 'Something worth keeping') {
  await page.fill('#note', text);
  await expect.poll(() => draft(page)).toContain(text);
}

test.describe('the draft is kept when the submission did not work', () => {
  test('a 500 keeps the draft, and a later visit restores it', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/error')), READY);
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'network');
    expect(await draft(page)).toContain('Something worth keeping');
    await page.reload();
    await expect(page.locator('#note')).toHaveValue('Something worth keeping');
  });

  test('a submission stopped by validation keeps the draft', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/ok'), '<label for="title">Title</label><input id="title" name="title" required>'), READY);
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('#title')).toHaveAttribute('aria-invalid', 'true');
    expect(await draft(page)).toContain('Something worth keeping');
  });

  test('a request that is never answered keeps the draft', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/hang')), READY);
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-submitting', '');
    await page.waitForTimeout(300);
    expect(await draft(page)).toContain('Something worth keeping');
  });

  test('a declined confirmation keeps the draft', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/ok')), READY);
    await page.evaluate(() => document.querySelector('form').addEventListener('vb:beforesubmit', (e) => e.preventDefault()));
    await typeNote(page);
    await page.click('#go');
    await page.waitForTimeout(200);
    expect(await draft(page)).toContain('Something worth keeping');
  });
});

test.describe('the draft is deleted when the submission worked', () => {
  test('a fetch success deletes it, and later typing starts a new one', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/ok')), READY);
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    await expect.poll(() => draft(page)).toBeNull();
    await typeNote(page, 'A second note');
  });

  test('a redirect deletes it', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/redirect')), READY);
    await typeNote(page);
    await Promise.all([page.waitForURL('**/__form/landed'), page.click('#go')]);
    expect(await draft(page)).toBeNull();
  });

  test('a native submission deletes it', async ({ page }) => {
    await loadForm(page, FORM('action="/__form/landed" method="get"'), READY);
    await typeNote(page);
    await Promise.all([page.waitForURL('**/__form/landed?**'), page.click('#go')]);
    expect(await draft(page)).toBeNull();
  });

  test('an email form that keeps its fields after sending deletes it', async ({ page }) => {
    await page.route('**/go/**', (route) => route.fulfill({
      status: 202, contentType: 'application/json', body: '{"status":"queued","id":"msg_test"}',
    }));
    await loadForm(page, `<form data-autosave="draft-test" data-vb-email-form data-vb-email-no-reset action="/contact" method="post">
      <label for="note">Message</label><textarea id="note" name="message"></textarea>
      <output data-vb-email-status></output><button type="submit" id="go">Send</button></form>`,
    'form[data-autosave-init][data-vb-email-form-init]');
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'success');
    await expect.poll(() => draft(page)).toBeNull();
  });
});
