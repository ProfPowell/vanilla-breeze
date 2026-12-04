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

const NEWS_READY = 'form[data-vb-newsletter-form-init]';
const NEWSLETTER = (attrs = '') => `<form action="/subscribe" method="post" data-vb-newsletter-form data-vb-newsletter-lists="release-notes" ${attrs}>
  <form-field><label for="e">Email</label><input id="e" name="email" type="email" required><output class="error"></output></form-field>
  <output data-vb-newsletter-status aria-live="polite"></output>
  <button type="submit" id="go">Subscribe</button>
</form>`;

test.describe('V8: with data-validate, nothing is sent until the form is valid', () => {
  test('email form: an invalid form sends nothing, a valid one sends once', async ({ page }) => {
    const sent = recordRequests(page);
    await accept(page);
    await loadForm(page, CONTACT('data-validate'), `${EMAIL_READY}[data-vb-enhanced]`);
    await page.click('#go');
    await expect(page.locator('#n')).toHaveAttribute('aria-invalid', 'true');
    await page.waitForTimeout(200);
    expect(sent).toEqual([]);
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.map((r) => r.path)).toEqual(['/go/contact']);
  });

  test('newsletter form: an invalid form sends nothing, a valid one sends once', async ({ page }) => {
    const sent = recordRequests(page);
    await page.route('**/go/**', (route) => route.fulfill({
      status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["release-notes"]}',
    }));
    await loadForm(page, NEWSLETTER('data-validate'), `${NEWS_READY}[data-vb-enhanced] form-field[data-upgraded]`);
    await page.fill('#e', 'not-an-address');
    await page.click('#go');
    await expect(page.locator('#e')).toHaveAttribute('aria-invalid', 'true');
    await page.waitForTimeout(200);
    expect(sent).toEqual([]);
    await page.fill('#e', 'ada@example.com');
    await page.click('#go');
    await expect(page.locator('[data-vb-newsletter-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.map((r) => ({ path: r.path, body: JSON.parse(r.body) }))).toEqual([
      { path: '/go/newsletter/subscribe', body: { email: 'ada@example.com', lists: ['release-notes'] } },
    ]);
  });

  test('newsletter form without data-validate still sends once', async ({ page }) => {
    const sent = recordRequests(page);
    await page.route('**/go/**', (route) => route.fulfill({
      status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["release-notes"]}',
    }));
    await loadForm(page, NEWSLETTER(), NEWS_READY);
    await page.fill('#e', 'ada@example.com');
    await page.click('#go');
    await expect(page.locator('[data-vb-newsletter-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.length).toBe(1);
  });
});

test.describe('the utilities and the coordinator: one sender, one request', () => {
  const slowAccept = (page) => page.route('**/go/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fulfill({ status: 202, contentType: 'application/json', body: '{"status":"queued","id":"msg_test"}' });
  });

  // The button is disabled while sending, which already stops a second
  // Enter. A scripted submit gets past a disabled button, so it is what
  // shows that the utility's own guard is there.
  test('email form: Enter twice and a scripted submit send one request', async ({ page }) => {
    const sent = recordRequests(page);
    await slowAccept(page);
    await loadForm(page, CONTACT('data-validate'), `${EMAIL_READY}[data-vb-enhanced]`);
    await fillContact(page);
    await page.focus('#n');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.evaluate(() => document.querySelector('form').requestSubmit());
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.length).toBe(1);
  });

  test('newsletter form: Enter twice and a scripted submit send one request', async ({ page }) => {
    const sent = recordRequests(page);
    await page.route('**/go/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.fulfill({ status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["release-notes"]}' });
    });
    await loadForm(page, NEWSLETTER('data-validate'), `${NEWS_READY}[data-vb-enhanced] form-field[data-upgraded]`);
    await page.fill('#e', 'ada@example.com');
    await page.focus('#e');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.evaluate(() => document.querySelector('form').requestSubmit());
    await expect(page.locator('[data-vb-newsletter-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.length).toBe(1);
  });

  test('email form with data-submit alone: the browser validates, then one request goes to /go/contact', async ({ page }) => {
    const sent = recordRequests(page);
    await accept(page);
    await loadForm(page, CONTACT('data-submit'), `${EMAIL_READY}[data-vb-enhanced]`);
    await page.click('#go');
    await page.waitForTimeout(200);
    expect(sent).toEqual([]);
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.map((r) => r.path)).toEqual(['/go/contact']);
  });

  test('an authored data-submit="fetch" does not make a second sender, and the console says so', async ({ page }) => {
    const sent = recordRequests(page);
    const warned = [];
    page.on('console', (m) => { if (m.type() === 'warning') warned.push(m.text()); });
    await accept(page);
    await loadForm(page, CONTACT('data-validate data-submit="fetch"').replace('action="/contact"', 'action="/__form/ok"'),
      `${EMAIL_READY}[data-vb-enhanced]`);
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.map((r) => r.path)).toEqual(['/go/contact']);
    expect(warned.some((line) => /data-submit="fetch"/.test(line) && /data-vb-email-form/.test(line))).toBe(true);
  });
});
