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
    await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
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

test.describe('the verdict is read after the submit event has finished', () => {
  test('a listener further up that cancels the submit keeps the draft', async ({ page }) => {
    await loadForm(page, FORM('action="/__form/landed" method="get"'), READY);
    // Registered on the document, so it runs after the form's own listeners.
    await page.evaluate(() => document.addEventListener('submit', (e) => e.preventDefault()));
    await typeNote(page);
    await page.click('#go');
    await page.waitForTimeout(300);
    expect(await draft(page)).toContain('Something worth keeping');
    expect(new URL(page.url()).pathname).not.toBe('/__form/landed');
  });

  test('a validated native form keeps the draft while invalid and deletes it when it goes', async ({ page }) => {
    await loadForm(page, FORM('data-validate action="/__form/landed" method="get"',
      '<label for="title">Title</label><input id="title" name="title" required>'), `${READY}[data-vb-enhanced]`);
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('#title')).toHaveAttribute('aria-invalid', 'true');
    expect(await draft(page)).toContain('Something worth keeping');
    await page.fill('#title', 'A title');
    await Promise.all([page.waitForURL('**/__form/landed?**'), page.click('#go')]);
    expect(await draft(page)).toBeNull();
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
    await loadForm(page, `<form data-autosave="draft-test" data-vb-email-form data-vb-email-no-reset action="/go/contact" method="post">
      <label for="note">Message</label><textarea id="note" name="message"></textarea>
      <button type="submit" id="go">Send</button></form>`,
    'form[data-autosave-init][data-vb-email-form-init]');
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    await expect.poll(() => draft(page)).toBeNull();
    await expect(page.locator('#note')).toHaveValue('Something worth keeping');
  });
});

test.describe('the newsletter form', () => {
  test('a subscription that keeps its field after sending deletes the draft', async ({ page }) => {
    await page.route('**/go/**', (route) => route.fulfill({
      status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["release-notes"]}',
    }));
    await loadForm(page, `<form data-autosave="draft-test" data-vb-newsletter-form data-vb-newsletter-lists="release-notes"
        data-vb-newsletter-no-reset action="/go/newsletter/subscribe" method="post">
      <label for="note">Email</label><input id="note" name="email" type="email">
      <button type="submit" id="go">Subscribe</button></form>`,
    'form[data-autosave-init][data-vb-newsletter-form-init]');
    await typeNote(page, 'ada@example.com');
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    await expect.poll(() => draft(page)).toBeNull();
    await expect(page.locator('#note')).toHaveValue('ada@example.com');
  });
});
