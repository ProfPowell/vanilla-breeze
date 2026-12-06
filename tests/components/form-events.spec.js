import { test, expect } from 'playwright/test';
import { loadForm, recordRequests, received, answer, simpleForm } from '../support/form-page.js';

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

// ── vb:response ──────────────────────────────────────────────────────

/** Resolve with a summary of the next vb:response. With `cancel`, the listener cancels the event. */
const nextResponse = (page, cancel = false) => page.evaluate((stop) => new Promise((resolve) => {
  document.addEventListener('vb:response', (event) => {
    const d = /** @type {CustomEvent} */ (event).detail;
    if (stop) event.preventDefault();
    resolve({ outcome: d.outcome, status: d.response?.status ?? null, text: d.text, data: d.data ?? null,
      submitter: d.submitter?.id ?? null, isRequest: d.request instanceof Request, released: !d.form.hasAttribute('data-submitting'), timedOut: d.timedOut });
  }, { once: true });
}), cancel);
const plainForm = simpleForm;

test('[F-V2] vb:response carries the outcome, the response and its body, after the form is released', async ({ page }) => {
  await loadForm(page, plainForm(answer({ status: '200', type: 'application/json', body: '{"id":7}' }), 'data-response="json"'));
  const seen = nextResponse(page);
  await page.click('#go');
  expect(await seen).toEqual({ outcome: 'success', status: 200, text: '{"id":7}', data: { id: 7 }, submitter: 'go', isRequest: true, released: true, timedOut: false });
});

test('[F-V2] a loading button has its label back when the event fires, so what a listener does to it stays', async ({ page }) => {
  await loadForm(page, plainForm('/__form/ok').replace('<button id="go"', '<button id="go" data-loading="Sending"'));
  const seen = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb:response', () => {
    const button = /** @type {HTMLElement} */ (document.getElementById('go'));
    resolve({ busy: button.getAttribute('aria-busy'), disabled: button.getAttribute('aria-disabled'), label: (button.textContent ?? '').trim() });
    button.textContent = 'Sent';
  }, { once: true })));
  await page.click('#go');
  expect(await seen).toEqual({ busy: null, disabled: null, label: 'Send' });
  await page.waitForTimeout(150);
  await expect(page.locator('#go')).toHaveText('Sent');
});

test('[F-V2] it is dispatched on the form, bubbles, can be cancelled, and comes before anything is shown', async ({ page }) => {
  await loadForm(page, plainForm(answer({ status: '500', type: 'text/plain', body: 'oops' })));
  const seen = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb:response', (event) => {
    const d = /** @type {CustomEvent} */ (event).detail;
    resolve({
      target: /** @type {Element} */ (event.target).id, form: d.form.id, bubbles: event.bubbles, cancelable: event.cancelable,
      keys: Object.keys(d).sort(), text: d.text, data: d.data, bodyUsed: d.response.bodyUsed,
      shown: d.form.hasAttribute('data-error'), busy: d.form.hasAttribute('aria-busy'),
      button: document.getElementById('go').hasAttribute('aria-disabled'),
    });
  }, { once: true })));
  await page.click('#go');
  expect(await seen).toEqual({
    target: 'f', form: 'f', bubbles: true, cancelable: true,
    keys: ['data', 'form', 'outcome', 'request', 'response', 'submitter', 'text', 'timedOut'], text: 'oops', bodyUsed: true,
    shown: false, busy: false, button: false,
  });
  // Not cancelled: the coordinator then shows the failure as it always does.
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
});

test('[F-V2] it fires with no response when the request fails or runs out of time', async ({ page }) => {
  await page.route('**/__form/dead', (route) => route.abort());
  await loadForm(page, plainForm('/__form/dead'));
  const seen = nextResponse(page);
  await page.click('#go');
  expect(await seen).toMatchObject({ outcome: 'failure', status: null, text: '', released: true, timedOut: false });

  // The time limit is told apart from a connection that failed.
  await loadForm(page, plainForm('/__form/hang', 'data-timeout="300"'));
  const late = nextResponse(page);
  await page.click('#go');
  expect(await late).toMatchObject({ outcome: 'failure', status: null, released: true, timedOut: true });

  await loadForm(page, plainForm('/__form/stall', 'data-timeout="300"'));
  const count = page.evaluate(() => new Promise((resolve) => {
    let n = 0;
    document.addEventListener('vb:response', () => { n += 1; });
    setTimeout(() => resolve(n), 1200);
  }));
  await page.click('#go');
  expect(await count).toBe(1);
});

test('[F-V2] cancelling it means the listener rendered: the coordinator shows nothing', async ({ page }) => {
  await loadForm(page, plainForm('/__form/ok'));
  const seen = nextResponse(page, true);
  await page.click('#go');
  expect((await seen).outcome).toBe('success');
  await page.waitForTimeout(200);
  await expect(page.locator('#f')).not.toHaveAttribute('data-success', /.*/);
  await expect(page.locator('#f [data-form-success]')).toHaveCount(0);
});

test('[F-V2] cancelling a refusal: no state, no messages, no marks, and a 205 resets nothing', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/invalid" method="post" data-validate data-submit="fetch">
    <form-field><label for="email">Email</label><input id="email" name="email" value="a@example.com"><output class="error" for="email"></output></form-field>
    <button id="go">Send</button></form>`);
  let seen = nextResponse(page, true);
  await page.click('#go');
  expect(await seen).toMatchObject({ outcome: 'invalid', status: 422, data: { errors: { email: 'That address is already registered.' } } });
  await page.waitForTimeout(200);
  await expect(page.locator('#f')).not.toHaveAttribute('data-error', /.*/);
  await expect(page.locator('#email')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('output[for="email"]')).toHaveText('');
  await expect(page.locator('#f [data-form-error]')).toHaveCount(0);

  await loadForm(page, plainForm(answer({ status: '205' })));
  await page.fill('#t', 'kept');
  seen = nextResponse(page, true);
  await page.click('#go');
  expect((await seen).outcome).toBe('success');
  await page.waitForTimeout(200);
  await expect(page.locator('#t')).toHaveValue('kept');
});

test('[F-V2 F-O7] cancelling a busy answer leaves no wait: the listener owns what happens next', async ({ page }) => {
  await loadForm(page, plainForm(answer({ status: '429', 'h.retry-after': '30' })));
  const sent = recordRequests(page);
  const seen = nextResponse(page, true);
  await page.click('#go');
  expect((await seen).outcome).toBe('busy');
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
  await page.click('#go');
  await expect.poll(() => sent.filter((r) => r.method === 'POST').length).toBe(2);
});

test('[F-V2] cancelling a redirect keeps the page where it is, with a usable form', async ({ page }) => {
  await loadForm(page, plainForm('/__form/redirect'));
  const seen = nextResponse(page, true);
  await page.click('#go');
  expect((await seen).outcome).toBe('redirect');
  await page.waitForTimeout(300);
  expect(page.url()).not.toContain('/__form/landed');
  await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
});

test('[F-V1 F-V2] a submission that vb:request stopped has no vb:response', async ({ page }) => {
  await loadForm(page, plainForm('/__form/ok'));
  const fired = page.evaluate(() => new Promise((resolve) => {
    let n = 0;
    document.addEventListener('vb:response', () => { n += 1; });
    document.addEventListener('vb:request', (event) => event.preventDefault(), { once: true });
    setTimeout(() => resolve(n), 400);
  }));
  await page.click('#go');
  expect(await fired).toBe(0);
});

test('[F-V2] the request on the event is the one that was sent, a listener\'s replacement included', async ({ page }) => {
  await loadForm(page, plainForm('/__form/ok'));
  await page.evaluate(() => document.addEventListener('vb:request', (event) => {
    /** @type {CustomEvent} */ (event).detail.request = new Request('/__form/landed?mine=1', { method: 'POST', body: 'a=1' });
  }, { once: true }));
  const seen = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb:response', (event) => {
    const d = /** @type {CustomEvent} */ (event).detail;
    resolve({ url: new URL(d.request.url).search, answered: new URL(d.response.url).pathname, text: d.text.includes('id="landed"') });
  }, { once: true })));
  await page.click('#go');
  expect(await seen).toEqual({ url: '?mine=1', answered: '/__form/landed', text: true });
});

test('[F-V2] a listener that throws does not stop the form from showing its outcome', async ({ page }) => {
  await loadForm(page, plainForm('/__form/ok'));
  await page.evaluate(() => document.addEventListener('vb:response', () => { throw new Error('listener broke'); }));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
});
