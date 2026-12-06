import { test, expect } from 'playwright/test';
import { loadForm, recordRequests } from '../support/form-page.js';

/** Console lines of one kind, as they arrive. */
function consoleLines(page, type) {
  const lines = [];
  page.on('console', (message) => { if (message.type() === type) lines.push(message.text()); });
  return lines;
}

// ── A dialog's own buttons ───────────────────────────────────────────

for (const mode of ['fetch', 'event']) {
  test(`a Cancel button with formmethod="dialog" closes the dialog in ${mode} mode, as the browser does`, async ({ page }) => {
    await loadForm(page, `<dialog id="d" open><form id="f" action="/__form/ok" method="post" data-validate data-submit="${mode}">
      <label for="n">Name</label><input id="n" name="n" required>
      <button id="go">Save</button><button id="cancel" value="cancel" formmethod="dialog" formnovalidate>Cancel</button></form></dialog>`);
    const sent = recordRequests(page);
    const errors = consoleLines(page, 'error');
    await page.evaluate(() => {
      /** @type {any} */ (window).submits = 0;
      document.addEventListener('vb:submit', () => { /** @type {any} */ (window).submits += 1; });
    });
    await page.click('#cancel');
    await expect(page.locator('#d')).not.toHaveAttribute('open', /.*/);
    expect(await page.evaluate(() => [/** @type {HTMLDialogElement} */ (document.getElementById('d')).returnValue, /** @type {any} */ (window).submits])).toEqual(['cancel', 0]);
    await expect(page.locator('#f')).not.toHaveAttribute('data-error', /.*/);
    await expect(page.locator('#f [data-form-error]')).toHaveCount(0);
    expect(sent).toHaveLength(0);
    expect(errors).toEqual([]);
  });
}

test('a form with method="dialog" still validates before it closes its dialog', async ({ page }) => {
  await loadForm(page, `<dialog id="d" open><form id="f" method="dialog" data-validate data-submit="fetch">
    <label for="n">Name</label><input id="n" name="n" required><button id="ok" value="ok">OK</button></form></dialog>`);
  await page.click('#ok');
  await expect(page.locator('#n')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#d')).toHaveAttribute('open', '');
  await page.fill('#n', 'Ada');
  await page.click('#ok');
  await expect(page.locator('#d')).not.toHaveAttribute('open', /.*/);
  expect(await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('d')).returnValue)).toBe('ok');
});

// ── The submit mode ──────────────────────────────────────────────────

test('data-submit is read without regard to case', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/__form/ok" method="post" data-submit="FETCH"><input name="t" value="T" aria-label="T"><button id="go">Send</button></form>');
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual(['POST /__form/ok']);
  expect(page.url()).toContain('__form-page-');
});

// ── What the console is told ─────────────────────────────────────────

test('[F-M4] a hidden field and the pressed button both name _method: the console says so', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/__form/ok" method="post" data-submit="fetch"><input type="hidden" name="_method" value="put"><button id="go" name="_method" value="delete">Delete</button></form>');
  const warnings = consoleLines(page, 'warning');
  const sent = recordRequests(page);
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].method).toBe('DELETE');
  expect(warnings.filter((line) => /both name _method/.test(line))).toHaveLength(1);
});

test('[F-E4] a file selected in a form that sends only its name: the console says so', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/__form/ok" method="post" data-submit="fetch"><input type="file" id="doc" name="doc" aria-label="Document"><button id="go">Send</button></form>');
  const warnings = consoleLines(page, 'warning');
  const sent = recordRequests(page);
  await page.setInputFiles('#doc', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toBe('doc=note.txt');
  expect(warnings.filter((line) => /multipart\/form-data/.test(line))).toHaveLength(1);
});

test('[F-M1] a fetch-mode form with no method is a GET, and the console says so once', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/__form/ok" data-submit="fetch"><input name="q" value="x" aria-label="Q"><button id="go">Search</button></form><form id="g" action="/__form/ok" method="get" data-submit="fetch"><input name="q" value="y" aria-label="Q"><button id="go2">Search</button></form>');
  const warnings = consoleLines(page, 'warning');
  const sent = recordRequests(page);
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(2);
  await page.click('#go2');
  await expect.poll(() => sent.length).toBe(3);
  expect(sent.map((r) => `${r.method} ${r.search}`)).toEqual(['GET ?q=x', 'GET ?q=x', 'GET ?q=y']);
  // Once for the form that names no method; never for the one that says get.
  expect(warnings.filter((line) => /no method/.test(line))).toHaveLength(1);
});

test('[F-V1] a listener that reads the request body leaves nothing to send: the console says why', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/__form/ok" method="post" data-submit="fetch"><input name="t" value="T" aria-label="T"><button id="go">Send</button></form>');
  const lines = consoleLines(page, 'warning');
  await page.evaluate(() => document.addEventListener('vb:request', (event) => { /** @type {CustomEvent} */ (event).detail.request.text(); }));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', /.+/);
  await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
  expect(lines.filter((line) => /could not be sent/.test(line))).toHaveLength(1);
});

// ── data-value-type at the gate, beside the other checks ─────────────

test('[F-J9] a value that does not fit, in a field with no form-field and no summary: the browser shows the message', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <label for="a">Amount</label><input id="a" name="a" data-value-type="number" data-message-value-type="Enter an amount." value="abc">
    <form-field><label for="b">Boxed</label><input id="b" name="b" data-value-type="number" value="5"><output class="error" for="b"></output></form-field>
    <button id="go">Send</button></form>`);
  await page.evaluate(() => {
    /** @type {any} */ (window).reported = [];
    const original = HTMLInputElement.prototype.reportValidity;
    HTMLInputElement.prototype.reportValidity = function reportValidity() {
      /** @type {any} */ (window).reported.push(`${this.id}: ${this.validationMessage}`);
      return original.call(this);
    };
  });
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('#a')).toBeFocused();
  expect(await page.evaluate(() => /** @type {any} */ (window).reported)).toEqual(['a: Enter an amount.']);
  expect(sent).toHaveLength(0);

  // A field in a form-field shows its own message, so the browser is not asked.
  await page.fill('#a', '3');
  await page.fill('#b', 'xyz');
  await page.click('#go');
  await expect(page.locator('form-field output.error')).toHaveText('Enter a valid value.');
  expect(await page.evaluate(() => /** @type {any} */ (window).reported)).toEqual(['a: Enter an amount.']);
});

test('[F-J9] a reset takes the type message back with the value it was about', async ({ page }) => {
  // data-submit alone: the browser validates, and would block on a stale message.
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-submit="fetch">
    <label for="a">Amount</label><input id="a" name="a" data-value-type="number" value="5"><button id="go">Send</button><button type="reset" id="reset">Reset</button></form>`);
  const sent = recordRequests(page);
  await page.fill('#a', 'abc');
  expect(await page.locator('#a').evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.customError)).toBe(true);
  await page.click('#reset');
  await expect.poll(() => page.locator('#a').evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.valid)).toBe(true);
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toBe('a=5');
});

test('[F-J9] a typed control tied to the form from outside it is rechecked as the user types', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch"><button id="go">Send</button></form>
    <label for="out">Amount</label><input id="out" name="a" form="f" data-value-type="number" value="abc">`);
  const valid = () => page.locator('#out').evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.valid);
  await page.click('#go');
  expect(await valid()).toBe(false);
  await page.fill('#out', '5');
  expect(await valid()).toBe(true);
  await expect(page.locator('#out')).not.toHaveAttribute('aria-invalid', /.*/);
});

test('[F-J9] a field with a type and data-match: neither check takes the other\'s message away', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <label for="a">Amount</label><input id="a" name="a" value="5">
    <label for="b">Again</label><input id="b" name="b" data-match="a" data-value-type="number" value="5"><button id="go">Send</button></form>`);
  const message = () => page.locator('#b').evaluate((el) => /** @type {HTMLInputElement} */ (el).validationMessage);
  // Not a number, and not a match either: the type speaks first, and typing does not silence it.
  await page.fill('#b', 'abc');
  expect(await message()).toBe('Enter a valid value.');
  // A number that does not match: now the match check speaks.
  await page.fill('#b', '6');
  expect(await message()).toBe('Values do not match');
  await page.fill('#b', '5');
  expect(await message()).toBe('');
});

test('[F-J9 F-H1] what is written beside the name on a component\'s input goes with the name to the component', async ({ page }) => {
  // The documented markup puts the name on the inner input, and the
  // component takes it over. The type and the header say how that named
  // field is sent, so they belong where the name is.
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" enctype="application/json" data-validate data-submit="fetch">
    <label for="size">Size</label><combo-box><input id="size" name="size" data-value-type="integer" data-message-value-type="Choose a size."><ul><li data-value="1">Small</li><li data-value="2">Large</li></ul></combo-box>
    <label for="d">Date</label><date-picker><input type="date" id="d" name="day" value="2026-04-15" data-header="X-Day"></date-picker>
    <label for="t">Time</label><time-picker><input type="time" id="t" name="at" value="09:30" data-header="X-At"></time-picker>
    <label for="c">Colour</label><color-picker><input type="color" id="c" name="tint" value="#6366f1" data-header="X-Tint"></color-picker>
    <button id="go">Send</button></form>`, 'combo-box[data-upgraded]');
  for (const tag of ['date-picker', 'time-picker', 'color-picker']) await page.waitForSelector(`${tag}[data-upgraded]`, { state: 'attached' });

  expect(await page.evaluate(() => ['combo-box', 'date-picker', 'time-picker', 'color-picker'].map((tag) => {
    const host = document.querySelector(tag);
    const inner = host.querySelector('input');
    const said = (el) => ['name', 'data-value-type', 'data-message-value-type', 'data-header'].filter((attr) => el.hasAttribute(attr)).map((attr) => `${attr}=${el.getAttribute(attr)}`).join(' ');
    return `${tag}: ${said(host)} | input: ${said(inner)}`;
  }))).toEqual([
    'combo-box: name=size data-value-type=integer data-message-value-type=Choose a size. | input: ',
    'date-picker: name=day data-header=X-Day | input: ',
    'time-picker: name=at data-header=X-At | input: ',
    'color-picker: name=tint data-header=X-Tint | input: ',
  ]);

  const sent = [];
  page.on('request', (request) => { if (request.method() === 'POST') sent.push({ body: request.postData(), headers: request.headers() }); });
  await page.locator('#size').fill('Lar');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toBe('{"size":2}');
  expect([sent[0].headers['x-day'], sent[0].headers['x-at'], sent[0].headers['x-tint']]).toEqual(['2026-04-15', '09:30', '#6366f1']);
});

test('[F-J9] in a wizard, a value that does not fit sends the user back to its step', async ({ page }) => {
  await loadForm(page, `<form id="w" data-wizard data-validate action="/__form/landed" method="get">
    <fieldset data-wizard-step><legend>One</legend><label for="a">Amount</label><input id="a" name="a" data-value-type="number" value="abc"></fieldset>
    <fieldset data-wizard-step><legend>Two</legend><label for="b">Note</label><input id="b" name="b"></fieldset></form>`, 'form[data-wizard-enhanced]');
  await page.click('[data-wizard-next]');
  // Either the step holds the user here, or the last step sends them back: the value never leaves.
  if (await page.locator('#b').isVisible()) {
    await page.locator('#w button[type="submit"], #w [data-wizard-submit]').first().click();
  }
  await expect(page.locator('#a')).toBeVisible();
  expect(await page.locator('#a').evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.valid)).toBe(false);
  expect(page.url()).not.toContain('/__form/landed');
});
