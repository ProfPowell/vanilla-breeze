/**
 * data-vb-email-form and data-vb-newsletter-form run on the form
 * coordinator: the coordinator validates, sends and shows the result, and
 * each utility supplies the service address and its own events. Tests the
 * working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { loadForm, recordRequests } from '../support/form-page.js';

const EMAIL_READY = 'form[data-vb-email-form-init]';
const CONTACT = (attrs = '') => `<form action="/go/contact" method="post" data-vb-email-form ${attrs}>
  <label for="n">Name</label><input id="n" name="name" required>
  <label for="e">Email</label><input id="e" name="email" type="email" required>
  <label for="s">Subject</label><input id="s" name="subject">
  <label for="m">Message</label><textarea id="m" name="message" required></textarea>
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
  test('posts the fields to /go/contact as JSON, never a recipient, and says so', async ({ page }) => {
    const sent = recordRequests(page);
    await accept(page);
    await loadForm(page, CONTACT('data-vb-email-to="victim@example.com"'), EMAIL_READY);
    await fillContact(page);
    const events = page.evaluate(() => new Promise((resolve) => {
      /** @type {string[]} */
      const seen = [];
      document.addEventListener('vb-email-form:submitting', () => seen.push('submitting'));
      document.addEventListener('vb-email-form:success', (e) => { seen.push(`success:${/** @type {CustomEvent} */ (e).detail.id}`); resolve(seen); });
    }));
    await page.click('#go');
    expect(await events).toEqual(['submitting', 'success:msg_test']);
    await expect(page.locator('form [data-form-success]')).toHaveText('Sent. Thank you.');
    await expect(page.locator('#m')).toHaveValue('');
    expect(sent.map((r) => ({ method: r.method, path: r.path, body: JSON.parse(/** @type {string} */ (r.body)) }))).toEqual([
      { method: 'POST', path: '/go/contact', body: { name: 'Ada', email: 'ada@example.com', subject: 'Hello', message: 'A note.' } },
    ]);
  });

  test('a refused send keeps what was typed and shows each message at its field', async ({ page }) => {
    await page.route('**/go/**', (route) => route.fulfill({
      status: 422, contentType: 'application/problem+json',
      body: JSON.stringify({ type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'The message was not sent.',
        errors: [{ detail: 'Enter an email address like name@example.com.', pointer: '#/email' }, { detail: 'Enter a message.', pointer: '#/message' }] }),
    }));
    await loadForm(page, CONTACT(), EMAIL_READY);
    await fillContact(page);
    const detail = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb-email-form:error', (e) => {
      const d = /** @type {CustomEvent} */ (e).detail;
      resolve({ status: d.status, outcome: d.outcome, title: d.body.title });
    }, { once: true })));
    await page.click('#go');
    expect(await detail).toEqual({ status: 422, outcome: 'invalid', title: 'Unprocessable Content' });
    const region = page.locator('form [data-form-error]');
    await expect(region).toContainText('Email: Enter an email address like name@example.com.');
    await expect(region).toContainText('Message: Enter a message.');
    await expect(region).toContainText('The message was not sent.');
    await expect(page.locator('#e')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#m')).toHaveValue('A note.');
  });

  test('a 503 shows the server\'s reason nowhere and the form\'s own failure text', async ({ page }) => {
    await page.route('**/go/**', (route) => route.fulfill({ status: 503, contentType: 'application/problem+json',
      body: '{"type":"about:blank","title":"Service Unavailable","status":503,"detail":"The contact form is not set up on this site."}' }));
    await loadForm(page, CONTACT('data-message-network="We could not send that. Please try later."'), EMAIL_READY);
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('form [data-form-error]')).toHaveText('We could not send that. Please try later.');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
    await expect(page.locator('#m')).toHaveValue('A note.');
  });

  test('data-vb-email-no-reset keeps the fields; the service address and headers come from VBService', async ({ page }) => {
    /** @type {{ url: string, app: string | undefined, accept: string | undefined, type: string | undefined } | null} */
    let seen = null;
    await page.route('https://api.example/**', (route) => {
      const headers = route.request().headers();
      seen = { url: route.request().url(), app: headers['x-app'], accept: headers.accept, type: headers['content-type'] };
      return route.fulfill({ status: 202, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"status":"queued","id":"m2"}' });
    });
    // A route answers the request itself, and the browser asks it no
    // preflight: what a real preflight is told is tested with the servers
    // (tests/unit/go-guard.test.js, go-reference.test.js).
    await loadForm(page, CONTACT('data-vb-email-no-reset'), EMAIL_READY);
    await page.evaluate(() => /** @type {any} */ (window).VB.service.configure({ headers: { 'X-App': 'vb' }, services: { contact: 'https://api.example/contact' } }));
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(seen).toEqual({ url: 'https://api.example/contact', app: 'vb', accept: 'application/json, application/problem+json', type: 'application/json' });
    await expect(page.locator('#m')).toHaveValue('A note.');
  });

  test('a password stays in the page; of a chosen file the name is sent, as a urlencoded form sends it, and the console says so; a name sent twice is a list; the pressed button\'s value goes too', async ({ page }) => {
    const sent = recordRequests(page);
    /** @type {string[]} */
    const warned = [];
    page.on('console', (m) => { if (m.type() === 'warning') warned.push(m.text()); });
    await accept(page);
    await loadForm(page, CONTACT().replace('<button type="submit" id="go">', `<label for="pw">Password</label><input id="pw" name="secret" type="password" value="hunter2">
      <label for="doc">File</label><input id="doc" name="doc" type="file">
      <label><input type="checkbox" name="topics" value="a" checked> A</label><label><input type="checkbox" name="topics" value="b" checked> B</label>
      <label><input type="checkbox" name="news" value="yes"> News</label>
      <button type="submit" id="go" name="via" value="form">`), EMAIL_READY);
    await fillContact(page);
    await page.setInputFiles('#doc', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(JSON.parse(/** @type {string} */ (sent[0].body))).toEqual({ name: 'Ada', email: 'ada@example.com', subject: 'Hello', message: 'A note.', doc: 'note.txt', topics: ['a', 'b'], via: 'form' });
    // The service takes text, whatever the form's encoding: said once, by the utility.
    expect(warned.filter((line) => /\[email-form\]/.test(line) && /file/.test(line) && /name/.test(line)).length).toBe(1);
  });

  test('[F-H1 F-H2] a data-header field goes to the site\'s own service as a header and leaves the body; to a service on another origin it stays in the body', async ({ page }) => {
    /** @type {{ token: string | undefined, body: any }[]} */
    const seen = [];
    const take = (/** @type {import('playwright/test').Route} */ route) => {
      seen.push({ token: route.request().headers()['x-csrf-token'], body: JSON.parse(route.request().postData() ?? '{}') });
      return route.fulfill({ status: 202, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"status":"queued","id":"m"}' });
    };
    await page.route('**/go/**', take);
    await page.route('https://api.example/**', take);
    await loadForm(page, CONTACT('data-vb-email-no-reset').replace('<button', '<input type="hidden" name="csrf" value="tok-1" data-header="X-CSRF-Token"><button'), EMAIL_READY);
    await fillContact(page);
    await page.click('#go');
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toEqual({ token: 'tok-1', body: { name: 'Ada', email: 'ada@example.com', subject: 'Hello', message: 'A note.' } });

    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    await page.evaluate(() => /** @type {any} */ (window).VB.service.configure({ services: { contact: 'https://api.example/contact' } }));
    await page.click('#go');
    await expect.poll(() => seen.length).toBe(2);
    expect(seen[1]).toEqual({ token: undefined, body: { name: 'Ada', email: 'ada@example.com', subject: 'Hello', message: 'A note.', csrf: 'tok-1' } });
  });

  test('[F-H1] only what the coordinator promoted leaves the body: a disabled field and an unchecked box that carry data-header take no other field with them', async ({ page }) => {
    /** @type {{ ref: string | undefined, opt: string | undefined, body: any } | null} */
    let seen = null;
    await page.route('**/go/**', (route) => {
      const headers = route.request().headers();
      seen = { ref: headers['x-ref'], opt: headers['x-opt'], body: JSON.parse(route.request().postData() ?? '{}') };
      return route.fulfill({ status: 202, contentType: 'application/json', body: '{"status":"queued","id":"m"}' });
    });
    await loadForm(page, CONTACT().replace('<button', `
      <input type="hidden" name="ref" value="keep-me">
      <input type="hidden" name="ref" value="never-sent" data-header="X-Ref" disabled>
      <input type="hidden" name="other" value="as-header" data-header="X-Ref">
      <label><input type="checkbox" name="opt" value="1" checked> Plain</label>
      <label><input type="checkbox" name="opt" value="1" data-header="X-Opt"> Promoted, not checked</label>
      <input type="hidden" value="header-only" data-header="X-Opt">
      <button`), EMAIL_READY);
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(seen).toEqual({
      ref: 'as-header', opt: 'header-only',
      body: { name: 'Ada', email: 'ada@example.com', subject: 'Hello', message: 'A note.', ref: 'keep-me', opt: '1' },
    });
  });

  test('a form with no method is posted, and the console says what the browser alone would do, not that a GET is sent', async ({ page }) => {
    const sent = recordRequests(page);
    /** @type {string[]} */
    const lines = [];
    page.on('console', (m) => lines.push(m.text()));
    await accept(page);
    await loadForm(page, CONTACT('data-validate').replace(' method="post"', ''), `${EMAIL_READY}[data-vb-enhanced]`);
    await expect(page.locator('form')).toHaveAttribute('method', 'post');
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => `${r.method} ${r.path}${r.search}`)).toEqual(['POST /go/contact']);
    expect(lines.filter((line) => /is sent as a GET/.test(line))).toEqual([]);
    expect(lines.filter((line) => /\[email-form\]/.test(line) && /no method/.test(line)).length).toBe(1);
  });

  test('an authored method="get" is replaced: the service takes a POST, and the console says so', async ({ page }) => {
    const sent = recordRequests(page);
    /** @type {string[]} */
    const warned = [];
    page.on('console', (m) => { if (m.type() === 'warning') warned.push(m.text()); });
    await accept(page);
    await loadForm(page, CONTACT().replace('method="post"', 'method="get"'), EMAIL_READY);
    await expect(page.locator('form')).toHaveAttribute('method', 'post');
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => `${r.method} ${r.path}${r.search}`)).toEqual(['POST /go/contact']);
    expect(warned.some((line) => /method="get"/.test(line) && /data-vb-email-form/.test(line))).toBe(true);
  });

  test('what an earlier version read is named in the console with what replaces it, not dropped without a word', async ({ page }) => {
    /** @type {string[]} */
    const warned = [];
    page.on('console', (m) => { if (m.type() === 'warning') warned.push(m.text()); });
    await loadForm(page, CONTACT('data-vb-email-success="Danke!" data-vb-email-error="Fehler." data-vb-email-loading-label="Sendet"')
      .replace('<button', '<output data-vb-email-status></output><button'), EMAIL_READY);
    for (const [gone, now] of [
      ['data-vb-email-success', 'data-message-success'], ['data-vb-email-error', 'data-message-network'],
      ['data-vb-email-loading-label', 'data-loading'], ['[data-vb-email-status]', '[data-form-success]'],
    ]) {
      expect(warned.filter((line) => line.includes(gone) && line.includes(now)).length, gone).toBe(1);
    }
  });

  test('a form that reads none of it is told nothing', async ({ page }) => {
    /** @type {string[]} */
    const warned = [];
    page.on('console', (m) => { if (m.type() === 'warning') warned.push(m.text()); });
    await loadForm(page, CONTACT('data-validate'), `${EMAIL_READY}[data-vb-enhanced]`);
    expect(warned.filter((line) => /\[email-form\]/.test(line))).toEqual([]);
  });

  test('the events tell a refusal from a failure, and a time limit from both', async ({ page }) => {
    const failure = () => page.evaluate(() => new Promise((resolve) => document.addEventListener('vb-email-form:error', (e) => {
      const d = /** @type {CustomEvent} */ (e).detail;
      resolve({ status: d.status, outcome: d.outcome, body: d.body, timedOut: d.timedOut });
    }, { once: true })));

    await page.route('**/go/**', (route) => route.abort());
    await loadForm(page, CONTACT('data-timeout="400"'), EMAIL_READY);
    await fillContact(page);
    const aborted = failure();
    await page.click('#go');
    expect(await aborted).toEqual({ status: 0, outcome: 'failure', body: '', timedOut: false });
    await expect(page.locator('#m')).toHaveValue('A note.');

    // No answer at all within the form's limit.
    await page.unroute('**/go/**');
    await page.route('**/go/**', () => {});
    const late = failure();
    await page.click('#go');
    expect(await late).toEqual({ status: 0, outcome: 'failure', body: '', timedOut: true });

    // A refusal has a status and the server's own words.
    await page.unroute('**/go/**');
    await page.route('**/go/**', (route) => route.fulfill({ status: 403, contentType: 'application/problem+json', body: '{"type":"about:blank","title":"Forbidden","status":403,"detail":"No."}' }));
    const refused = failure();
    await page.click('#go');
    expect(await refused).toEqual({ status: 403, outcome: 'denied', body: { type: 'about:blank', title: 'Forbidden', status: 403, detail: 'No.' }, timedOut: false });
  });

  test('a copy of an adapted form is adapted too: its request goes to the service as JSON, and the utility\'s events fire', async ({ page }) => {
    const sent = recordRequests(page);
    await accept(page);
    await loadForm(page, CONTACT(), EMAIL_READY);
    await page.evaluate(() => {
      const form = /** @type {HTMLFormElement} */ (document.querySelector('form'));
      const copy = /** @type {HTMLFormElement} */ (form.cloneNode(true));
      form.replaceWith(copy);
    });
    await fillContact(page);
    const fired = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb-email-form:success', (e) => resolve(/** @type {CustomEvent} */ (e).detail.id), { once: true })));
    await page.click('#go');
    expect(await fired).toBe('msg_test');
    expect(sent.map((r) => ({ path: r.path, body: JSON.parse(/** @type {string} */ (r.body)) }))).toEqual([
      { path: '/go/contact', body: { name: 'Ada', email: 'ada@example.com', subject: 'Hello', message: 'A note.' } },
    ]);
  });
});

const NEWS_READY = 'form[data-vb-newsletter-form-init]';
const SIGNUP = (attrs = '') => `<form action="/go/newsletter/subscribe" method="post" data-vb-newsletter-form data-vb-newsletter-lists="release-notes" ${attrs}>
  <form-field><label for="e">Email</label><input id="e" name="email" type="email" required><output class="error"></output></form-field>
  <button type="submit" id="go">Subscribe</button>
</form>`;
const subscribed = (page, lists = ['release-notes']) => page.route('**/go/**', (route) => route.fulfill({
  status: 201, contentType: 'application/json', body: JSON.stringify({ status: 'subscribed', lists }),
}));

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
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => r.path)).toEqual(['/go/contact']);
  });

  test('newsletter form: an invalid form sends nothing, a valid one sends once', async ({ page }) => {
    const sent = recordRequests(page);
    await subscribed(page);
    await loadForm(page, SIGNUP('data-validate'), `${NEWS_READY}[data-vb-enhanced] form-field[data-upgraded]`);
    await page.fill('#e', 'not-an-address');
    await page.click('#go');
    await expect(page.locator('#e')).toHaveAttribute('aria-invalid', 'true');
    await page.waitForTimeout(200);
    expect(sent).toEqual([]);
    await page.fill('#e', 'ada@example.com');
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => ({ path: r.path, body: JSON.parse(/** @type {string} */ (r.body)) }))).toEqual([
      { path: '/go/newsletter/subscribe', body: { email: 'ada@example.com', lists: ['release-notes'] } },
    ]);
  });

  test('newsletter form without data-validate still sends once', async ({ page }) => {
    const sent = recordRequests(page);
    await subscribed(page);
    await loadForm(page, SIGNUP(), NEWS_READY);
    await page.fill('#e', 'ada@example.com');
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.length).toBe(1);
  });
});

test.describe('the utilities and the coordinator: one sender, one request', () => {
  const slowAccept = (page) => page.route('**/go/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fulfill({ status: 202, contentType: 'application/json', body: '{"status":"queued","id":"msg_test"}' });
  });

  // While a request is pending the coordinator drops every further submit,
  // however it arrives: Enter, another click, a script.
  test('email form: Enter twice and a scripted submit send one request', async ({ page }) => {
    const sent = recordRequests(page);
    await slowAccept(page);
    await loadForm(page, CONTACT('data-validate'), `${EMAIL_READY}[data-vb-enhanced]`);
    await fillContact(page);
    await page.focus('#n');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.evaluate(() => /** @type {HTMLFormElement} */ (document.querySelector('form')).requestSubmit());
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.length).toBe(1);
  });

  test('newsletter form: Enter twice and a scripted submit send one request', async ({ page }) => {
    const sent = recordRequests(page);
    await page.route('**/go/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.fulfill({ status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["release-notes"]}' });
    });
    await loadForm(page, SIGNUP('data-validate'), `${NEWS_READY}[data-vb-enhanced] form-field[data-upgraded]`);
    await page.fill('#e', 'ada@example.com');
    await page.focus('#e');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.evaluate(() => /** @type {HTMLFormElement} */ (document.querySelector('form')).requestSubmit());
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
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
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => r.path)).toEqual(['/go/contact']);
  });

  test('an authored data-submit="event" or data-response="html" is replaced: the coordinator sends, and reads JSON, and the console says so', async ({ page }) => {
    const sent = recordRequests(page);
    /** @type {string[]} */
    const warned = [];
    page.on('console', (m) => { if (m.type() === 'warning') warned.push(m.text()); });
    await accept(page);
    await loadForm(page, CONTACT('data-validate data-submit="event" data-response="html"'), `${EMAIL_READY}[data-vb-enhanced]`);
    await expect(page.locator('form')).toHaveAttribute('data-submit', 'fetch');
    await expect(page.locator('form')).toHaveAttribute('data-response', 'json');
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => r.path)).toEqual(['/go/contact']);
    expect(warned.some((line) => /data-submit="event"/.test(line) && /data-vb-email-form/.test(line))).toBe(true);
    expect(warned.some((line) => /data-response="html"/.test(line) && /data-vb-email-form/.test(line))).toBe(true);
  });

  test('a form with neither data-validate nor data-submit is the coordinator\'s too: an invalid one is stopped by the browser, a valid one sent once', async ({ page }) => {
    const sent = recordRequests(page);
    await accept(page);
    await loadForm(page, CONTACT(), `${EMAIL_READY}[data-vb-enhanced]`);
    await page.click('#go');
    await page.waitForTimeout(200);
    expect(sent).toEqual([]);
    await fillContact(page);
    await page.locator('#s').press('Enter');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => r.path)).toEqual(['/go/contact']);
  });
});

const NEWSLETTER = (mode = '', attrs = '') => `<form action="/go/newsletter/${mode || 'subscribe'}" method="post" data-vb-newsletter-form${mode ? `="${mode}"` : ''} ${attrs}>
  <label for="ne">Email</label><input id="ne" name="email" type="email">
  <fieldset><legend>Lists</legend>
    <label><input type="checkbox" name="lists" value="weekly-digest" checked> Weekly</label>
    <label><input type="checkbox" name="lists" value="release-notes"> Releases</label></fieldset>
  <button type="submit" id="go">Subscribe</button></form>`;
const NEWSLETTER_READY = 'form[data-vb-newsletter-form-init]';

test('newsletter: one JSON request with the email and the checked lists, and the coordinator says it worked', async ({ page }) => {
  const sent = recordRequests(page);
  await page.route('**/go/**', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["weekly-digest"]}' }));
  await loadForm(page, NEWSLETTER(), NEWSLETTER_READY);
  await page.fill('#ne', 'ada@example.com');
  const detail = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb-newsletter-form:success', (e) => resolve(/** @type {CustomEvent} */ (e).detail), { once: true })));
  await page.click('#go');
  expect(await detail).toEqual({ mode: 'subscribe', lists: ['weekly-digest'], response: { status: 'subscribed', lists: ['weekly-digest'] } });
  await expect(page.locator('form [data-form-success]')).toHaveText('Sent. Thank you.');
  await expect(page.locator('#ne')).toHaveValue('');
  expect(sent.map((r) => ({ path: r.path, body: JSON.parse(/** @type {string} */ (r.body)) }))).toEqual([
    { path: '/go/newsletter/subscribe', body: { email: 'ada@example.com', lists: ['weekly-digest'] } },
  ]);
});

test('newsletter: the server\'s messages appear at the email field and the list group', async ({ page }) => {
  await page.route('**/go/**', (route) => route.fulfill({ status: 422, contentType: 'application/problem+json',
    body: JSON.stringify({ type: 'about:blank', title: 'Unprocessable Content', status: 422,
      errors: [{ detail: 'Enter an email address like name@example.com.', pointer: '#/email' }, { detail: 'Choose at least one list.', pointer: '#/lists' }] }) }));
  await loadForm(page, NEWSLETTER(), NEWSLETTER_READY);
  const detail = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb-newsletter-form:error', (e) => {
    const d = /** @type {CustomEvent} */ (e).detail;
    resolve({ mode: d.mode, status: d.status, outcome: d.outcome, errors: d.body.errors.length });
  }, { once: true })));
  await page.click('#go');
  expect(await detail).toEqual({ mode: 'subscribe', status: 422, outcome: 'invalid', errors: 2 });
  const region = page.locator('form [data-form-error]');
  await expect(region).toContainText('Email: Enter an email address like name@example.com.');
  await expect(region).toContainText('Lists: Choose at least one list.');
});

test('newsletter: with no list checked the default lists are sent; unsubscribe goes to its own route', async ({ page }) => {
  const sent = recordRequests(page);
  await page.route('**/go/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"unsubscribed","lists":["release-notes"]}' }));
  await loadForm(page, NEWSLETTER('unsubscribe', 'data-vb-newsletter-lists="release-notes"').replace(' checked', ''), NEWSLETTER_READY);
  await page.fill('#ne', 'ada@example.com');
  const events = page.evaluate(() => new Promise((resolve) => {
    /** @type {unknown[]} */
    const seen = [];
    document.addEventListener('vb-newsletter-form:submitting', (e) => seen.push(/** @type {CustomEvent} */ (e).detail));
    document.addEventListener('vb-newsletter-form:success', (e) => { seen.push(/** @type {CustomEvent} */ (e).detail.mode); resolve(seen); });
  }));
  await page.click('#go');
  await expect(page.locator('form')).toHaveAttribute('data-success', '');
  expect(await events).toEqual([{ mode: 'unsubscribe' }, 'unsubscribe']);
  // An unsubscribe form keeps what was typed: there may be more to leave.
  await expect(page.locator('#ne')).toHaveValue('ada@example.com');
  expect(sent.map((r) => ({ path: r.path, body: JSON.parse(/** @type {string} */ (r.body)) }))).toEqual([
    { path: '/go/newsletter/unsubscribe', body: { email: 'ada@example.com', lists: ['release-notes'] } },
  ]);
});

test('newsletter: data-vb-newsletter-no-reset keeps the fields, and the service address comes from VBService', async ({ page }) => {
  /** @type {string | null} */
  let url = null;
  await page.route('https://api.example/**', (route) => {
    url = route.request().url();
    return route.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"status":"subscribed","lists":["weekly-digest"]}' });
  });
  await loadForm(page, NEWSLETTER('', 'data-vb-newsletter-no-reset'), NEWSLETTER_READY);
  await page.evaluate(() => /** @type {any} */ (window).VB.service.configure({ services: { newsletter: 'https://api.example/news/' } }));
  await page.fill('#ne', 'ada@example.com');
  await page.click('#go');
  await expect(page.locator('form')).toHaveAttribute('data-success', '');
  expect(url).toBe('https://api.example/news/subscribe');
  await expect(page.locator('#ne')).toHaveValue('ada@example.com');
});

test('newsletter: what an earlier version read is named in the console for the two modes that no longer read it, and not for preferences', async ({ page }) => {
  /** @type {string[]} */
  const warned = [];
  page.on('console', (m) => { if (m.type() === 'warning') warned.push(m.text()); });
  const old = 'data-vb-newsletter-subscribed="Willkommen" data-vb-newsletter-unsubscribed="Abgemeldet" data-vb-newsletter-error="Fehler." data-vb-newsletter-loading-label="Sendet"';
  await loadForm(page, NEWSLETTER('', old).replace('</fieldset>', '</fieldset><output data-vb-newsletter-status></output>'), NEWSLETTER_READY);
  for (const [gone, now] of [
    ['data-vb-newsletter-subscribed', 'data-message-success'], ['data-vb-newsletter-unsubscribed', 'data-message-success'],
    ['data-vb-newsletter-error', 'data-message-network'], ['data-vb-newsletter-loading-label', 'data-loading'],
    ['[data-vb-newsletter-status]', '[data-form-success]'],
  ]) {
    expect(warned.filter((line) => line.includes(gone) && line.includes(now)).length, gone).toBe(1);
  }

  // Preferences mode still reads its status element and its texts.
  warned.length = 0;
  await loadForm(page, NEWSLETTER('preferences', 'data-vb-newsletter-saved="Gespeichert" data-vb-newsletter-error="Fehler." data-vb-newsletter-loading-label="Sendet"')
    .replace('</fieldset>', '</fieldset><output data-vb-newsletter-status></output>'), NEWSLETTER_READY);
  expect(warned.filter((line) => /\[newsletter-form\]/.test(line))).toEqual([]);
});

test('newsletter: the error event says when the time limit passed', async ({ page }) => {
  await page.route('**/go/**', () => {});
  await loadForm(page, NEWSLETTER('', 'data-timeout="400"'), NEWSLETTER_READY);
  await page.fill('#ne', 'ada@example.com');
  const detail = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb-newsletter-form:error', (e) => {
    const d = /** @type {CustomEvent} */ (e).detail;
    resolve({ mode: d.mode, status: d.status, outcome: d.outcome, timedOut: d.timedOut });
  }, { once: true })));
  await page.click('#go');
  expect(await detail).toEqual({ mode: 'subscribe', status: 0, outcome: 'failure', timedOut: true });
});

test('newsletter preferences keep their own sender: a change of lists is two requests, and the status is the form\'s own', async ({ page }) => {
  const sent = recordRequests(page);
  await page.route('**/go/newsletter/preferences**', (route) => route.fulfill({ status: 200, contentType: 'application/json',
    body: '{"subscriptions":["weekly-digest"],"available":["weekly-digest","release-notes"]}' }));
  await page.route('**/go/newsletter/subscribe', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["release-notes"]}' }));
  await page.route('**/go/newsletter/unsubscribe', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"unsubscribed","lists":["weekly-digest"]}' }));
  await loadForm(page, NEWSLETTER('preferences').replace('</fieldset>', '</fieldset><output data-vb-newsletter-status aria-live="polite"></output>'), `${NEWSLETTER_READY}[data-vb-enhanced]`);
  await page.fill('#ne', 'ada@example.com');
  await page.locator('#ne').blur();
  await expect(page.locator('[name="lists"][value="weekly-digest"]')).toBeChecked();
  await page.uncheck('[name="lists"][value="weekly-digest"]');
  await page.check('[name="lists"][value="release-notes"]');
  await page.click('#go');
  await expect(page.locator('[data-vb-newsletter-status]')).toHaveAttribute('data-state', 'success');
  expect(sent.filter((r) => r.method === 'POST').map((r) => ({ path: r.path, body: JSON.parse(/** @type {string} */ (r.body)) }))).toEqual([
    { path: '/go/newsletter/subscribe', body: { email: 'ada@example.com', lists: ['release-notes'] } },
    { path: '/go/newsletter/unsubscribe', body: { email: 'ada@example.com', lists: ['weekly-digest'] } },
  ]);
});
