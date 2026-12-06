import { test, expect } from 'playwright/test';
import { loadForm, recordRequests, received } from '../support/form-page.js';

const form = (id, extra = '') => `<form id="f" action="/__form/contract/echo?case=${id}" method="post" data-submit="fetch" data-response="json">
  <input name="t" value="T">${extra}<button id="go">Send</button></form>`;
const unique = (testInfo, name) => `${name}-${testInfo.project.name}-${Date.now()}`;

test('[F-V1] vb:request carries the form, the submitter and the Request', async ({ page }, testInfo) => {
  await loadForm(page, form(unique(testInfo, 'v1')));
  const seen = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb:request', (event) => {
    const { form, submitter, request } = /** @type {CustomEvent} */ (event).detail;
    resolve({ form: form.id, submitter: submitter.id, isRequest: request instanceof Request, method: request.method, cancelable: event.cancelable, bubbled: event.currentTarget === document });
  }, { once: true })));
  await page.click('#go');
  expect(await seen).toEqual({ form: 'f', submitter: 'go', isRequest: true, method: 'POST', cancelable: true, bubbled: true });
});

test('[F-V1] vb:request comes after vb:beforesubmit and before anything is sent', async ({ page }, testInfo) => {
  await loadForm(page, form(unique(testInfo, 'v1-order')));
  const sent = recordRequests(page);
  await page.evaluate(() => {
    /** @type {any} */ (window).order = [];
    for (const type of ['vb:beforesubmit', 'vb:request']) {
      document.addEventListener(type, () => /** @type {any} */ (window).order.push(type));
    }
    // A field added on vb:beforesubmit, as bot protection adds one, is in the Request.
    document.addEventListener('vb:beforesubmit', (event) => {
      const input = Object.assign(document.createElement('input'), { type: 'hidden', name: 'added', value: '1' });
      /** @type {CustomEvent} */ (event).detail.form.append(input);
    });
    document.addEventListener('vb:request', (event) => {
      /** @type {any} */ (window).body = /** @type {CustomEvent} */ (event).detail.request.clone().text();
    });
  });
  const posts = () => sent.filter((r) => r.method === 'POST').length;
  expect(posts()).toBe(0);
  await page.click('#go');
  await expect.poll(posts).toBe(1);
  expect(await page.evaluate(() => /** @type {any} */ (window).order)).toEqual(['vb:beforesubmit', 'vb:request']);
  expect(await page.evaluate(() => /** @type {any} */ (window).body)).toBe('t=T&added=1');
});

test('[F-V1 F-A2] a listener can add a header, which is how a site opts in to X-Requested-With', async ({ page }, testInfo) => {
  const id = unique(testInfo, 'v1-header');
  await loadForm(page, form(id));
  await page.evaluate(() => document.addEventListener('vb:request', (event) => {
    /** @type {CustomEvent} */ (event).detail.request.headers.set('X-Requested-With', 'XMLHttpRequest');
  }));
  await page.click('#go');
  await expect.poll(() => received(page, id)).not.toBeNull();
  expect((await received(page, id)).headers['x-requested-with']).toBe('XMLHttpRequest');
});

test('[F-V1] a listener can replace the request', async ({ page }, testInfo) => {
  const id = unique(testInfo, 'v1-replace');
  await loadForm(page, form(`${id}-unused`));
  await page.evaluate((target) => document.addEventListener('vb:request', (event) => {
    /** @type {CustomEvent} */ (event).detail.request = new Request(`/__form/contract/echo?case=${target}`, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: '{"replaced":true}',
    });
  }), id);
  await page.click('#go');
  await expect.poll(() => received(page, id)).not.toBeNull();
  expect((await received(page, id)).data).toEqual({ replaced: true });
  expect(await received(page, `${id}-unused`)).toBeNull();
});

test('[F-V1] cancelling it sends nothing and gives the form back', async ({ page }, testInfo) => {
  await loadForm(page, form(unique(testInfo, 'v1-cancel')));
  const sent = recordRequests(page);
  await page.evaluate(() => document.addEventListener('vb:request', (event) => event.preventDefault(), { once: true }));
  await page.click('#go');
  await page.waitForTimeout(200);
  expect(sent.filter((r) => r.method === 'POST')).toHaveLength(0);
  await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
  // Nothing went wrong, so nothing says so.
  await expect(page.locator('#f')).not.toHaveAttribute('data-error', /.*/);
  await page.click('#go');
  await expect.poll(() => sent.filter((r) => r.method === 'POST').length).toBe(1);
});

for (const [title, setup, said] of [
  ['a listener that leaves something that is not a Request', () => document.addEventListener('vb:request', (event) => { /** @type {CustomEvent} */ (event).detail.request = 'nope'; }), /left something that is not a Request/],
  ['a promoted header value the browser refuses', () => { /** @type {HTMLInputElement} */ (document.querySelector('[data-header]')).value = 'line\nbreak'; }, /is not a header the browser will send/],
  ['an address no Request can be built from', () => document.getElementById('f').setAttribute('action', 'https://user:secret@other.example/x'), /its request could not be built/],
]) {
  test(`${title}: nothing is sent, the form is released and says so`, async ({ page }, testInfo) => {
    await loadForm(page, form(unique(testInfo, 'v1-bad'), '<input type="hidden" name="h" value="ok" data-header="X-Note">'));
    await page.evaluate(setup);
    // Every request from here on, to any address: a string left in place of
    // the Request would otherwise go out as a GET to a path of that name.
    const requested = [];
    const logged = [];
    page.on('request', (request) => requested.push(`${request.method()} ${new URL(request.url()).pathname}`));
    page.on('console', (message) => { if (message.type() === 'error') logged.push(message.text()); });
    await page.click('#go');
    await expect(page.locator('#f [data-form-error]')).toBeVisible();
    await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
    expect(requested).toEqual([]);
    expect(logged.filter((line) => said.test(line))).toHaveLength(1);
  });
}

test('[F-V1] only fetch mode makes a Request: event mode and a native submit fire no vb:request', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/landed" method="get" data-validate data-submit="event"><input name="t" value="T"><button id="go">Send</button></form>
    <form id="n" action="/__form/landed" method="get" data-validate><input name="t" value="T"><button id="go-n">Send</button></form>`);
  await page.evaluate(() => {
    /** @type {any} */ (window).requests = 0;
    document.addEventListener('vb:request', () => { /** @type {any} */ (window).requests += 1; });
    document.getElementById('n').addEventListener('submit', () => sessionStorage.setItem('vb-request-count', String(/** @type {any} */ (window).requests)));
  });
  await page.click('#go');
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => /** @type {any} */ (window).requests)).toBe(0);
  await page.click('#go-n');
  await page.waitForURL('**/__form/landed**');
  expect(await page.evaluate(() => sessionStorage.getItem('vb-request-count'))).toBe('0');
});
