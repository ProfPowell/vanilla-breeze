import { test, expect } from 'playwright/test';
import { loadForm, recordRequests, answer, simpleForm as FORM } from '../support/form-page.js';

const problem = (status, extra = {}) => ({ status: String(status), type: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', status, ...extra }) });

const SHOWN = [
  ['[F-O6 F-S2] a 401 is denied', { status: '401' }, 'denied', 'This was refused. You may need to sign in again.'],
  ['[F-O6] a 403 is denied', { status: '403' }, 'denied', 'This was refused. You may need to sign in again.'],
  ['[F-O8 F-S2] a 500 is a failure', { status: '500' }, 'failure', 'Something went wrong. Please try again.'],
  // A 5xx is the server's own trouble. What it says about it is for its
  // operator ("VB_KV binding is not configured…"), not for the visitor.
  ['[F-O8] a 500 that explains itself is still shown in the form\'s own words', problem(500, { detail: 'NullPointerException at Contact.java:12' }), 'failure', 'Something went wrong. Please try again.'],
  ['[F-O7] a 503 with Retry-After that explains itself is busy, in the form\'s own words', { ...problem(503, { detail: 'pool exhausted' }), 'h.retry-after': '0' }, 'busy', 'The server is busy. Wait a moment, then try again.'],
  ['[F-O7] a 429 that says when to come back is shown in the server\'s words', problem(429, { detail: 'You have sent five messages this hour. Try again after 3 pm.' }), 'busy', 'You have sent five messages this hour. Try again after 3 pm.'],
  ['[F-O8] a 404 that explains itself is shown in the server\'s words', { status: '404', type: 'application/json', body: '{"error":"not_found","message":"That list no longer exists.","status":404}' }, 'failure', 'That list no longer exists.'],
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

test('[F-O2] a 201 with Location and a JSON body is data, not a place to go', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '201', 'h.location': '/__form/landed', type: 'application/json', body: '{"id":7}' })));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await page.waitForTimeout(150);
  expect(page.url()).not.toContain('/__form/landed');
});

test('[F-O2] a Location that names this very page with a fragment loads the page again, as a native post would', async ({ page }) => {
  await loadForm(page, FORM('/__form/ok'));
  const here = page.url();
  await page.evaluate((to) => {
    /** @type {any} */ (window).before = true;
    /** @type {HTMLElement} */ (document.getElementById('f')).setAttribute('action', to);
  }, answer({ status: '204', 'h.location': `${here}#saved` }));
  await page.click('#go');
  await page.waitForFunction(() => !(/** @type {any} */ (window).before) && !!document.querySelector('#f[data-vb-enhanced]'));
  expect(page.url()).toBe(`${here}#saved`);
});

test('a copy of an enhanced form is a form like any other: it is enhanced when it joins the page', async ({ page }) => {
  await loadForm(page, FORM('/__form/ok'));
  await page.evaluate(() => {
    const copy = /** @type {HTMLFormElement} */ (/** @type {HTMLElement} */ (document.getElementById('f')).cloneNode(true));
    copy.id = 'copy';
    /** @type {HTMLElement} */ (copy.querySelector('#go')).id = 'go2';
    /** @type {HTMLElement} */ (copy.querySelector('#t')).id = 't2';
    /** @type {HTMLElement} */ (document.querySelector('main')).append(copy);
    /** @type {any} */ (window).before = true;
  });
  await page.click('#go2');
  await expect(page.locator('#copy')).toHaveAttribute('data-success', '');
  expect(await page.evaluate(() => /** @type {any} */ (window).before)).toBe(true);
});

test('a message is text, never markup', async ({ page }) => {
  await loadForm(page, FORM(answer(problem(403, { detail: '<img src=x onerror="window.hit=1"> <b>bold</b>' }))));
  await page.click('#go');
  await expect(page.locator('#f [data-form-error]')).toHaveText('<img src=x onerror="window.hit=1"> <b>bold</b>');
  expect(await page.evaluate(() => [/** @type {any} */ (window).hit, document.querySelectorAll('#f [data-form-error] img, #f [data-form-error] b').length])).toEqual([undefined, 0]);
});

// ── Server messages find their fields ────────────────────────────────

const PROFILE = (action) => `<form id="f" action="${action}" method="post" data-validate data-submit="fetch">
  <form-field><label for="name">Name</label><input id="name" name="name"><output class="error" for="name"></output></form-field>
  <form-field><label for="email">Email</label><input id="email" name="customer[email]" value="a@example.com"><output class="error" for="email"></output></form-field>
  <fieldset><legend>Lists</legend>
    <label><input type="checkbox" name="lists[]" value="a"> A</label><label><input type="checkbox" name="lists[]" value="b"> B</label></fieldset>
  <button id="go">Send</button></form>`;

test('[F-X1 F-X3 F-X4] problem JSON: each message at its field, the rest for the form, the status phrase nowhere', async ({ page }) => {
  await loadForm(page, PROFILE(answer({ status: '422', type: 'application/problem+json', body: JSON.stringify({
    type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'Not saved.',
    errors: [
      { detail: 'Enter your name.', pointer: '#/name' },
      { detail: 'That address is taken.', pointer: '#/customer/email' },
      { detail: 'Choose at least one list.', pointer: '#/lists/0' },
      { detail: 'No such account.', pointer: '#/account' },
    ] }) })));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'invalid');
  await expect(page.locator('output[for="name"]')).toHaveText('Enter your name.');
  await expect(page.locator('output[for="email"]')).toHaveText('That address is taken.');
  const region = page.locator('#f [data-form-error]');
  await expect(region).toContainText('Lists: Choose at least one list.');
  await expect(region).toContainText('No such account.');
  await expect(region).toContainText('Not saved.');
  await expect(region).not.toContainText('Unprocessable Content');
  await expect(page.locator('[name="lists[]"]').first()).toHaveAttribute('aria-invalid', 'true');
  // The form's own message leads, and each message is a line of its own.
  await expect(region.locator('[data-form-error-line]')).toHaveText(['Not saved.', 'Lists: Choose at least one list.', 'No such account.']);
});

test('[F-X2 F-X3] a map with dotted, capitalised keys and a list of messages', async ({ page }) => {
  await loadForm(page, PROFILE(answer({ status: '400', type: 'application/json', body: JSON.stringify({
    errors: { 'Customer.Email': ['Taken.', 'Too long.'], Name: 'Required.' } }) })));
  await page.click('#go');
  await expect(page.locator('output[for="email"]')).toHaveText('Taken. Too long.');
  await expect(page.locator('output[for="name"]')).toHaveText('Required.');
});

test('[F-X4] a problem with a type of its own shows its title', async ({ page }) => {
  await loadForm(page, PROFILE(answer({ status: '422', type: 'application/problem+json', body: JSON.stringify({
    type: 'https://example.com/probs/credit', title: 'You do not have enough credit.', status: 422 }) })));
  await page.click('#go');
  await expect(page.locator('#f [data-form-error]')).toHaveText('You do not have enough credit.');
  await expect(page.locator('#f [data-form-error]')).toBeFocused();
});

test('[F-X3] a path with an index finds the row it names, and failing that the group', async ({ page }) => {
  await loadForm(page, `<form id="f" action="${answer({ status: '422', type: 'application/problem+json', body: JSON.stringify({
    type: 'about:blank', status: 422,
    errors: [
      { detail: 'Enter a quantity.', pointer: '#/items/1/qty' },
      { detail: 'Choose a colour.', pointer: '#/colours/2' },
    ] }) })}" method="post" data-validate data-submit="fetch">
    <form-field><label for="q0">Quantity, first row</label><input id="q0" name="items[0][qty]" value="1"><output class="error" for="q0"></output></form-field>
    <form-field><label for="q1">Quantity, second row</label><input id="q1" name="items[1][qty]"><output class="error" for="q1"></output></form-field>
    <fieldset><legend>Colours</legend>
      <label><input type="checkbox" name="colours[]" value="r"> Red</label><label><input type="checkbox" name="colours[]" value="g"> Green</label></fieldset>
    <button id="go">Send</button></form>`);
  await page.click('#go');
  await expect(page.locator('output[for="q1"]')).toHaveText('Enter a quantity.');
  await expect(page.locator('output[for="q0"]')).toHaveText('');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Colours: Choose a colour.');
});

// ── Busy, the time limit, and saying that it is still sending ────────

const posts = (sent) => sent.filter((r) => r.method === 'POST').length;

test('[F-O7] a 429 with Retry-After: the form waits that long, then can be sent again', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM(answer({ status: '429', 'h.retry-after': '2' })));
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await expect(page.locator('#f [data-form-error]')).toHaveText('The server is busy. Wait a moment, then try again.');
  await expect(page.locator('#go')).toHaveAttribute('aria-disabled', 'true');
  await page.locator('#t').press('Enter');
  await page.clock.fastForward(1000);
  expect(posts(sent)).toBe(1);
  await page.clock.fastForward(1100);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
  // "Wait a moment" is no longer true: the form says that it can be sent.
  await expect(page.locator('#f [data-form-error]')).toHaveText('You can try again now.');
  await page.locator('#t').press('Enter');
  await expect.poll(() => posts(sent)).toBe(2);
});

test('[F-O7] a delay of an hour is cut to a minute; no delay means at once', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM(answer({ status: '503', 'h.retry-after': '3600' })));
  await page.click('#go');
  // The answer first: moving the clock while the request is pending would
  // run into the time limit instead.
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await expect(page.locator('#go')).toHaveAttribute('aria-disabled', 'true');
  await page.clock.fastForward(59000);
  await expect(page.locator('#go')).toHaveAttribute('aria-disabled', 'true');
  await page.clock.fastForward(2000);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);

  await loadForm(page, FORM(answer({ status: '429' })));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
});

test('[F-O7] a loading button gets its label back, and stays unavailable for the wait', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM(answer({ status: '429', 'h.retry-after': '5' })).replace('<button id="go"', '<button id="go" data-loading="Sending"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await expect(page.locator('#go')).not.toHaveAttribute('aria-busy', /.*/);
  await expect(page.locator('#go')).toHaveText('Send');
  await expect(page.locator('#go')).toHaveAttribute('aria-disabled', 'true');
  await page.clock.fastForward(5100);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
});

test('[F-O7] a dialog can still be cancelled while its form waits', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, `<dialog id="d"><form id="f" action="${answer({ status: '429', 'h.retry-after': '30' })}" method="post" data-submit="fetch">
    <label for="t">Title</label><input id="t" name="t" value="T">
    <button id="go">Send</button><button id="no" formmethod="dialog" formnovalidate>Cancel</button></form></dialog>`);
  await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('d')).showModal());
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await expect(page.locator('#go')).toHaveAttribute('aria-disabled', 'true');
  await page.click('#no');
  await expect(page.locator('#d')).not.toHaveAttribute('open', /.*/);
});

test('[F-O7] cancelling the dialog does not end the wait: opened again, the form is still held and still says why', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, `<dialog id="d"><form id="f" action="${answer({ status: '429', 'h.retry-after': '30' })}" method="post" data-submit="fetch">
    <label for="t">Title</label><input id="t" name="t" value="T">
    <button id="go">Send</button><button id="no" formmethod="dialog" formnovalidate>Cancel</button></form></dialog>`);
  const sent = recordRequests(page);
  const open = () => page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('d')).showModal());
  await open();
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await page.click('#no');
  await expect(page.locator('#d')).not.toHaveAttribute('open', /.*/);

  await open();
  await expect(page.locator('#go')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await expect(page.locator('#f [data-form-error]')).toHaveText('The server is busy. Wait a moment, then try again.');
  await page.locator('#t').press('Enter');
  await page.clock.fastForward(1000);
  expect(posts(sent)).toBe(1);

  await page.clock.fastForward(30000);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
  await page.locator('#t').press('Enter');
  await expect.poll(() => posts(sent)).toBe(2);
});

test('[F-L1 F-L2 F-O1] past the time limit: a failure that says no answer arrived, and nothing is lost', async ({ page }) => {
  await loadForm(page, FORM('/__form/hang', 'data-timeout="300"'));
  await page.fill('#t', 'my text');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#f [data-form-error]')).toHaveText('No answer arrived. What you entered is still here. Try again.');
  await expect(page.locator('#t')).toHaveValue('my text');
  await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
});

test('[F-L1] the default is 30 seconds, 0 means none, and a request with a file has none', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM('/__form/hang'));
  await page.click('#go');
  await page.clock.fastForward(29000);
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
  await page.clock.fastForward(2000);
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');

  await loadForm(page, FORM('/__form/hang', 'data-timeout="0"'));
  await page.click('#go');
  await page.clock.fastForward(120000);
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');

  await loadForm(page, FORM('/__form/hang', 'enctype="multipart/form-data"').replace('<button', '<input type="file" id="doc" name="doc" aria-label="File"><button'));
  await page.setInputFiles('#doc', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await page.click('#go');
  await page.clock.fastForward(120000);
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
});

test('[F-L1] a limit the form sets counts for a request with a file too; an empty file field is no file', async ({ page }) => {
  await page.clock.install();
  const upload = (attrs) => FORM('/__form/hang', `enctype="multipart/form-data" ${attrs}`).replace('<button', '<input type="file" id="doc" name="doc" aria-label="File"><button');
  const file = { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') };

  // The author wrote a limit: an upload that stalls is abandoned at it.
  await loadForm(page, upload('data-timeout="300"'));
  await page.setInputFiles('#doc', file);
  await page.click('#go');
  await page.clock.fastForward(400);
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#f [data-form-error]')).toHaveText('No answer arrived. What you entered is still here. Try again.');

  // A limit that is not a time is no limit written: a file then has none.
  await loadForm(page, upload('data-timeout="soon"'));
  await page.setInputFiles('#doc', file);
  await page.click('#go');
  await page.clock.fastForward(120000);
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');

  // No file chosen: the default applies, as for any form.
  await loadForm(page, upload(''));
  await page.click('#go');
  await page.clock.fastForward(29000);
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
  await page.clock.fastForward(2000);
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
});

test('[F-L1] a limit longer than a timer can count is a long limit, not none at all', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM('/__form/hang', 'data-timeout="99999999999"'));
  await page.click('#go');
  await page.clock.fastForward(120000);
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
  await expect(page.locator('#f')).not.toHaveAttribute('data-error', /.*/);
});

test('[F-L1] a data-timeout that is not a time falls back to the default', async ({ page }) => {
  await page.clock.install();
  for (const written of ['soon', '-5', '']) {
    await loadForm(page, FORM('/__form/hang', `data-timeout="${written}"`));
    await page.click('#go');
    await page.clock.fastForward(29000);
    await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
    await page.clock.fastForward(2000);
    await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  }
});

test('the limit passes while the body is still arriving: one failure, and nothing is rendered late', async ({ page }) => {
  await loadForm(page, FORM('/__form/stall', 'data-timeout="300"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await page.waitForTimeout(500);
  await expect(page.locator('#f')).not.toHaveAttribute('data-success', /.*/);
  await expect(page.locator('#f [data-form-error]')).toHaveText('No answer arrived. What you entered is still here. Try again.');
});

test('[F-S1] a request that takes more than a second is announced as in progress', async ({ page }) => {
  await loadForm(page, FORM('/__form/slow?ms=1800', 'data-message-sending="Wird gesendet"'));
  await page.click('#go');
  await expect(page.locator('[aria-live]', { hasText: 'Wird gesendet' })).toHaveCount(1);
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
});

test('[F-S1] in a modal dialog the announcement is made inside it, where it can be heard', async ({ page }) => {
  await loadForm(page, `<dialog id="d"><form id="f" action="/__form/slow?ms=1800" method="post" data-submit="fetch">
    <label for="t">Title</label><input id="t" name="t" value="T"><button id="go">Send</button></form></dialog>`);
  await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('d')).showModal());
  await page.click('#go');
  await expect(page.locator('#d [aria-live]', { hasText: 'Sending…' })).toHaveCount(1);
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
});

test('[F-S1] a request that is answered within a second is not announced', async ({ page }) => {
  await loadForm(page, FORM('/__form/slow?ms=200', 'data-message-sending="Wird gesendet"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await page.waitForTimeout(1300);
  await expect(page.locator('[aria-live]', { hasText: 'Wird gesendet' })).toHaveCount(0);
});

test('[F-L1] a request a vb:request listener put in place is under the time limit too, and its own signal still counts', async ({ page }) => {
  await loadForm(page, FORM('/__form/ok', 'data-timeout="300"'));
  await page.evaluate(() => document.addEventListener('vb:request', (event) => {
    /** @type {any} */ (window).mine = new AbortController();
    /** @type {CustomEvent} */ (event).detail.request = new Request('/__form/hang', { method: 'POST', body: 'a=1', signal: /** @type {any} */ (window).mine.signal });
  }));
  await page.click('#go');
  await expect(page.locator('#f [data-form-error]')).toHaveText('No answer arrived. What you entered is still here. Try again.');

  // The listener's own abort ends the request as well, and that is not the time limit.
  await page.evaluate(() => document.getElementById('f').setAttribute('data-timeout', '0'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
  await page.evaluate(() => /** @type {any} */ (window).mine.abort());
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Something went wrong. Please try again.');
});

test('[F-X4] with data-submit alone the browser validates the form, and a server message still does not stop the next submit', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/invalid" method="post" data-submit="fetch">
    <form-field><label for="email">Email</label><input id="email" name="email" value="a@example.com"><output class="error" for="email"></output></form-field>
    <label for="code">Code</label><input id="code" name="code" value="1234">
    <button id="go">Send</button></form>
    <button id="out" form="f">Send from outside</button>`, 'form[data-vb-enhanced] form-field[data-upgraded]');
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('output[for="email"]')).toHaveText('That address is already registered.');
  await expect(page.locator('#code')).toHaveAttribute('aria-invalid', 'true');
  expect(posts(sent)).toBe(1);
  // The same values again: the server judges the new attempt, not the browser the old message.
  await page.click('#go');
  await expect.poll(() => posts(sent)).toBe(2);
  await expect(page.locator('output[for="email"]')).toHaveText('That address is already registered.');
  // Enter in a field, and a button outside the form, are submits as well.
  await page.locator('#code').press('Enter');
  await expect.poll(() => posts(sent)).toBe(3);
  await page.click('#out');
  await expect.poll(() => posts(sent)).toBe(4);
});

test('[F-X4] a server message goes when its field is edited, and all of them at the next submit', async ({ page }) => {
  await loadForm(page, PROFILE(answer({ status: '422', type: 'application/problem+json', body: JSON.stringify({
    type: 'about:blank', status: 422, detail: 'Not saved.',
    errors: [{ detail: 'Enter your name.', pointer: '#/name' }, { detail: 'Choose at least one list.', pointer: '#/lists' }] }) })));
  await page.click('#go');
  await expect(page.locator('output[for="name"]')).toHaveText('Enter your name.');
  await page.fill('#name', 'Ada');
  await expect(page.locator('output[for="name"]')).toHaveText('');
  await page.check('[name="lists[]"][value="b"]');
  await expect(page.locator('[name="lists[]"]').first()).not.toHaveAttribute('aria-invalid', /.*/);
  await expect(page.locator('#f [data-form-error] [data-form-error-line]')).toHaveText(['Not saved.']);
});

test('[F-X4] with data-submit alone a server message stops no submit, however the submit starts', async ({ page }) => {
  // requestSubmit() is validated by the browser before any event, as a click is.
  await loadForm(page, `<form id="f" action="/__form/invalid" method="post" data-submit="fetch">
    <form-field><label for="email">Email</label><input id="email" name="email" value="a@example.com"><output class="error" for="email"></output></form-field>
    <label for="code">Code</label><input id="code" name="code" value="1234"></form>`, 'form[data-vb-enhanced] form-field[data-upgraded]');
  const sent = recordRequests(page);
  const submit = () => page.evaluate(() => /** @type {HTMLFormElement} */ (document.getElementById('f')).requestSubmit());
  await submit();
  await expect(page.locator('output[for="email"]')).toHaveText('That address is already registered.');
  await expect(page.locator('#code')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#f [data-form-error]')).toContainText('Code:');
  expect(posts(sent)).toBe(1);
  // Neither message is the control's validity: the browser has nothing to stop the next attempt with.
  expect(await page.evaluate(() => ['email', 'code'].map((id) => /** @type {HTMLInputElement} */ (document.getElementById(id)).validity.valid))).toEqual([true, true]);
  await submit();
  await expect.poll(() => posts(sent)).toBe(2);
});

test('[F-X4] with data-submit alone, a message that has only its field to show it takes focus there', async ({ page }) => {
  await loadForm(page, `<form id="f" action="${answer({ status: '422', type: 'application/problem+json', body: JSON.stringify({ errors: [{ detail: 'That address is taken.', pointer: '#/email' }] }) })}" method="post" data-submit="fetch">
    <label for="first">First</label><input id="first" name="first" value="x">
    <form-field><label for="email">Email</label><input id="email" name="email" value="a@example.com"><output class="error" for="email"></output></form-field>
    <button id="go">Send</button></form>`, 'form[data-vb-enhanced] form-field[data-upgraded]');
  await page.click('#go');
  await expect(page.locator('output[for="email"]')).toHaveText('That address is taken.');
  await expect(page.locator('#email')).toBeFocused();
  expect(await page.locator('#email').evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.valid)).toBe(true);
});

test('[F-S1] a dialog can be cancelled while its form is being sent: the request goes on, and what comes of it is in the form', async ({ page }) => {
  await loadForm(page, `<dialog id="d"><form id="f" action="/__form/slow?ms=1200" method="post" data-submit="fetch">
    <label for="t">Title</label><input id="t" name="t" value="T">
    <button id="go">Send</button><button id="no" formmethod="dialog" formnovalidate>Cancel</button></form></dialog>`);
  const sent = recordRequests(page);
  await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('d')).showModal());
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
  await page.click('#no');
  await expect(page.locator('#d')).not.toHaveAttribute('open', /.*/);
  // Still the one request: it is not sent again, and the form shows how it ended.
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  expect(posts(sent)).toBe(1);
});

test('[F-O7] during the wait every submit control is unavailable, not only the one that was pressed', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM(answer({ status: '429', 'h.retry-after': '5' }))
    .replace('</form>', '<button id="draft" name="draft" value="1">Save draft</button><button id="clear" type="reset">Clear</button><button id="off" aria-disabled="true">Later</button></form>'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await expect(page.locator('#go')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#draft')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#clear')).not.toHaveAttribute('aria-disabled', /.*/);
  await page.clock.fastForward(5100);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
  await expect(page.locator('#draft')).not.toHaveAttribute('aria-disabled', /.*/);
  // A control the author had marked stays as the author marked it.
  await expect(page.locator('#off')).toHaveAttribute('aria-disabled', 'true');
});

test('[F-O7] a reset during the wait leaves the form saying why it cannot be sent; when the wait is over the form says that', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM(answer({ ...problem(429, { detail: 'Too many messages. Try again in five seconds.' }), 'h.retry-after': '5' }), 'data-message-retry="Jetzt geht es wieder."'));
  await page.click('#go');
  const region = page.locator('#f [data-form-error]');
  await expect(region).toHaveText('Too many messages. Try again in five seconds.');
  await page.evaluate(() => /** @type {HTMLFormElement} */ (document.getElementById('f')).reset());
  await page.clock.fastForward(100);
  await expect(region).toBeVisible();
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await page.clock.fastForward(5000);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
  await expect(region).toHaveText('Jetzt geht es wieder.');
});
