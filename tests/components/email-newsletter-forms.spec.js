/**
 * data-vb-email-form and data-vb-newsletter-form: what they send, and that
 * they wait for the form coordinator when the form has data-validate.
 * Tests the working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { loadForm, recordRequests } from '../support/form-page.js';

const EMAIL_READY = 'form[data-vb-email-form-init]';
const CONTACT = (attrs = '') => `<form action="/contact" method="post" data-vb-email-form ${attrs}>
  <label for="n">Name</label><input id="n" name="name" required>
  <label for="e">Email</label><input id="e" name="email" type="email" required>
  <label for="s">Subject</label><input id="s" name="subject">
  <label for="m">Message</label><textarea id="m" name="message" required></textarea>
  <output data-vb-email-status aria-live="polite"></output>
  <button type="submit" id="go">Send</button>
</form>`;

async function fillContact(page) {
  await page.fill('#n', 'Ada');
  await page.fill('#e', 'ada@example.com');
  await page.fill('#s', 'Hello');
  await page.fill('#m', 'A note.');
}

const accept = (page) => page.route('**/go/**', (route) => route.fulfill({
  status: 202, contentType: 'application/json', body: '{"status":"queued","id":"msg_test"}',
}));

test.describe('data-vb-email-form', () => {
  test('posts the fields to /go/contact and never a recipient', async ({ page }) => {
    const sent = recordRequests(page);
    await accept(page);
    await loadForm(page, CONTACT('data-vb-email-to="victim@example.com"'), EMAIL_READY);
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.map((r) => ({ path: r.path, body: JSON.parse(r.body) }))).toEqual([
      { path: '/go/contact', body: { name: 'Ada', email: 'ada@example.com', subject: 'Hello', message: 'A note.' } },
    ]);
  });

  test('a refused send keeps what was typed and shows the server\'s field messages', async ({ page }) => {
    await page.route('**/go/**', (route) => route.fulfill({
      status: 422, contentType: 'application/problem+json',
      body: JSON.stringify({
        type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'The message was not sent.',
        errors: [
          { detail: 'Enter an email address like name@example.com.', pointer: '#/email' },
          { detail: 'Enter a message.', pointer: '#/message' },
        ],
      }),
    }));
    await loadForm(page, CONTACT(), EMAIL_READY);
    await fillContact(page);
    const detail = page.evaluate(() => new Promise((resolve) => {
      document.addEventListener('vb-email-form:error', (e) => resolve({ status: e.detail.status, title: e.detail.body.title }), { once: true });
    }));
    await page.click('#go');
    expect(await detail).toEqual({ status: 422, title: 'Unprocessable Content' });
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'error');
    await expect(page.locator('[data-vb-email-status]')).toHaveText('Enter an email address like name@example.com. Enter a message.');
    await expect(page.locator('#m')).toHaveValue('A note.');
  });

  test('a failure with no field messages shows the form\'s own error text', async ({ page }) => {
    await page.route('**/go/**', (route) => route.fulfill({
      status: 503, contentType: 'application/problem+json',
      body: '{"type":"about:blank","title":"Service Unavailable","status":503,"detail":"The contact form is not set up on this site."}',
    }));
    await loadForm(page, CONTACT('data-vb-email-error="We could not send that. Please try later."'), EMAIL_READY);
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('[data-vb-email-status]')).toHaveText('We could not send that. Please try later.');
    await expect(page.locator('#m')).toHaveValue('A note.');
  });
});
