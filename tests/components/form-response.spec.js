import { test, expect } from 'playwright/test';
import { loadForm, recordRequests, answer, simpleForm as FORM } from '../support/form-page.js';

const problem = (status, extra = {}) => ({ status: String(status), type: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', status, ...extra }) });

const SHOWN = [
  ['[F-O6 F-S2] a 401 is denied', { status: '401' }, 'denied', 'This was refused. Sign in again, then try once more.'],
  ['[F-O6] a 403 is denied', { status: '403' }, 'denied', 'This was refused. Sign in again, then try once more.'],
  ['[F-O8 F-S2] a 500 is a failure', { status: '500' }, 'failure', 'Something went wrong. Please try again.'],
  ['[F-O8] a 413 shows the limit the server names', problem(413, { detail: 'The request is larger than 32 KB.' }), 'failure', 'The request is larger than 32 KB.'],
  ['[F-O8] a 413 that names none', { status: '413' }, 'failure', 'This is too large to send. Remove or shrink an attachment, then try again.'],
  ['[F-O5] a 422 with nothing readable in it', { status: '422', type: 'application/json', body: '{not json' }, 'invalid', 'This was not accepted. Check what you entered and try again.'],
  ['[F-O7] a 429 is busy', { status: '429' }, 'busy', 'The server is busy. Wait a moment, then try again.'],
  ['[F-O8] a 503 with no Retry-After is a failure', { status: '503' }, 'failure', 'Something went wrong. Please try again.'],
  ['[F-O8] a 404 is a failure', { status: '404' }, 'failure', 'Something went wrong. Please try again.'],
  ['[F-O5] a 422 that is not JSON is a failure', { status: '422', type: 'text/plain', body: 'no' }, 'failure', 'Something went wrong. Please try again.'],
];

for (const [title, parts, state, text] of SHOWN) {
  test(title, async ({ page }) => {
    await loadForm(page, FORM(answer(parts)));
    await page.click('#go');
    await expect(page.locator('#f')).toHaveAttribute('data-error', state);
    await expect(page.locator('#f [data-form-error]')).toHaveText(text);
    await expect(page.locator('#f [data-form-error]')).toHaveAttribute('role', 'alert');
    await expect(page.locator('#t')).toHaveValue('T');
    await expect(page.locator('#f')).not.toHaveAttribute('aria-busy', /.*/);
    await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
    await expect(page.locator('#f')).not.toHaveAttribute('data-success', /.*/);
  });
}

test('[F-O4 F-S3] a 204 is a success', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '204' })));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#f [data-form-success]')).toHaveText('Sent. Thank you.');
});

test('[F-O4] a 205 also resets the form', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '205' })));
  await page.fill('#t', 'changed');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#t')).toHaveValue('T');
});

test('[F-O4] a 200 does not reset the form', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '200', type: 'application/json', body: '{"id":7}' }), 'data-response="json"'));
  await page.fill('#t', 'changed');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#t')).toHaveValue('changed');
});

test('[F-O1] no response is a failure', async ({ page }) => {
  await page.route('**/__form/dead', (route) => route.abort());
  await loadForm(page, FORM('/__form/dead'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Something went wrong. Please try again.');
});

test('[F-O2] a 2xx with Location: the page goes there with one request', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '204', 'h.location': '/__form/landed' })));
  const sent = recordRequests(page);
  await page.click('#go');
  await page.waitForURL('**/__form/landed');
  expect(sent.filter((r) => r.path === '/__form/landed')).toHaveLength(1);
});

test('[F-O2] a Location is read against the address that answered', async ({ page }) => {
  // The answer comes from /__form/answer, so "landed" is /__form/landed.
  await loadForm(page, FORM(answer({ status: '201', 'h.location': 'landed' })));
  await page.click('#go');
  await page.waitForURL('**/__form/landed');
});

test('[F-O2] a Location that is not a web address is not followed, and runs nothing', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '204', 'h.location': 'javascript:window.hit=1' })));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => /** @type {any} */ (window).hit)).toBeUndefined();
  expect(page.url()).toContain('__form-page-');
});

test('[F-O2] with data-response="json" a Location is not followed', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '201', 'h.location': '/__form/landed', type: 'application/json', body: '{"id":7}' }), 'data-response="json"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  expect(page.url()).not.toContain('/__form/landed');
});

test('[F-S1] the form is busy while the request is pending, and not after', async ({ page }) => {
  await loadForm(page, FORM('/__form/slow?ms=1500'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#f')).not.toHaveAttribute('aria-busy', /.*/);
});

test('[F-S1] an aria-busy the author set is given back as it was', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '500' }), 'aria-busy="false"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#f')).toHaveAttribute('aria-busy', 'false');
});

test('[F-S2] an authoring error is a failure', async ({ page }) => {
  await loadForm(page, FORM('/__form/ok').replace('method="post"', 'method="query"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
});

test('the text for an outcome: the attribute, then what the author wrote, then the default', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '401' }), 'data-message-denied="Bitte melden Sie sich an."'));
  await page.click('#go');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Bitte melden Sie sich an.');

  await loadForm(page, FORM(answer({ status: '401' })).replace('<label', '<p data-form-error hidden>Das hat nicht geklappt.</p><label'));
  await page.click('#go');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Das hat nicht geklappt.');
});

test('the server\'s own words come before the attribute and before what the author wrote', async ({ page }) => {
  await loadForm(page, FORM(answer(problem(403, { detail: 'Your trial has ended.' })), 'data-message-denied="Bitte melden Sie sich an."')
    .replace('<label', '<p data-form-error hidden>Das hat nicht geklappt.</p><label'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'denied');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Your trial has ended.');

  // The next failure carries no words of its own: what the author wrote comes back.
  await page.evaluate((to) => document.getElementById('f').setAttribute('action', to), answer({ status: '500' }));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Das hat nicht geklappt.');
});

test('a message is text, never markup', async ({ page }) => {
  await loadForm(page, FORM(answer(problem(500, { detail: '<img src=x onerror="window.hit=1"> <b>bold</b>' }))));
  await page.click('#go');
  await expect(page.locator('#f [data-form-error]')).toHaveText('<img src=x onerror="window.hit=1"> <b>bold</b>');
  expect(await page.evaluate(() => [/** @type {any} */ (window).hit, document.querySelectorAll('#f [data-form-error] img, #f [data-form-error] b').length])).toEqual([undefined, 0]);
});
