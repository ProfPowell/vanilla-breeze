/**
 * The form re-renders itself (V4; F-O3, F-O9, F-O10 and F-R1 to F-R6 of the
 * form submission contract): in fetch mode an HTML answer from the page's
 * own origin replaces the form, so a server written for no script needs no
 * change. Nothing else on the page is rendered.
 */

import { test, expect } from 'playwright/test';
import { loadForm, loadFormNoScript, serveSource, recordRequests, answer, simpleForm as FORM } from '../support/form-page.js';

const html = (body, status = '200') => answer({ status, type: 'text/html; charset=utf-8', body });

/** Open the test server's profile page: a form that posts to an endpoint which re-renders it. */
async function openProfile(page) {
  await serveSource(page);
  await page.goto('/__form/contract/form');
  await page.waitForSelector('#profile[data-vb-enhanced]');
}

test('[F-O3 F-R1 F-R5 F-K1] an invalid post is re-rendered in place, with focus on the summary', async ({ page }) => {
  await openProfile(page);
  const sent = recordRequests(page);
  await page.fill('#profile [name="customer[email]"]', 'ada@example.com');
  await page.click('#go');
  await expect(page.locator('#profile output.error').first()).toHaveText('Enter your name.');
  await expect(page.locator('#profile [name="customer[email]"]')).toHaveValue('ada@example.com');
  await expect(page.locator('#profile [data-form-summary]')).toBeFocused();
  await expect(page.locator('#profile')).toHaveAttribute('data-vb-enhanced', '');
  expect(page.url()).toContain('/__form/contract/form');
  expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual(['POST /__form/contract/rerender']);

  await page.fill('#profile [name="name"]', 'Ada');
  await page.click('#go');
  await page.waitForURL('**/__form/landed');
});

test('[F-R1] the form that arrives is a working form: a second invalid post is re-rendered as well', async ({ page }) => {
  await openProfile(page);
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('#profile [data-form-summary]')).toBeFocused();
  await page.evaluate(() => { /** @type {any} */ (document.getElementById('profile')).firstRender = true; });
  await page.click('#go');
  await expect.poll(() => sent.filter((r) => r.method === 'POST').length).toBe(2);
  // A new element again, with one summary and one message.
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (document.getElementById('profile')).firstRender)).toBeUndefined();
  await expect(page.locator('#profile [data-form-summary]')).toHaveCount(1);
  await expect(page.locator('#profile [data-summary-list] li')).toHaveCount(1);
  await expect(page.locator('#profile output.error').first()).toHaveText('Enter your name.');
  await expect(page.locator('form')).toHaveCount(1);
});

test('[F-R6] a selected file survives the re-render', async ({ page }) => {
  await openProfile(page);
  await page.setInputFiles('#profile [name="doc"]', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await page.click('#go');
  await expect(page.locator('#profile output.error').first()).toHaveText('Enter your name.');
  expect(await page.locator('#profile [name="doc"]').evaluate((el) => /** @type {HTMLInputElement} */ (el).files?.[0]?.name)).toBe('note.txt');
});

test('[F-R6] files the server has taken are not offered to it again: an accepted form arrives without them', async ({ page }) => {
  const upload = (status) => FORM(html('<form id="f" action="/__form/ok" method="post" enctype="multipart/form-data" data-submit="fetch"><input type="file" id="doc" name="doc" aria-label="File"><button id="go">Send</button></form>', status), 'enctype="multipart/form-data"')
    .replace('<button', '<input type="file" id="doc" name="doc" aria-label="File"><button');
  const chosen = () => page.locator('#doc').evaluate((el) => /** @type {HTMLInputElement} */ (el).files?.length);
  for (const [status, kept] of [['200', 0], ['422', 1]]) {
    await loadForm(page, upload(status));
    await page.setInputFiles('#doc', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
    await page.evaluate(() => { /** @type {any} */ (document.getElementById('f')).first = true; });
    await page.click('#go');
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (document.getElementById('f')).first)).toBeUndefined();
    expect(await chosen()).toBe(kept);
  }
});

test('[F-R2 F-R5] a 2xx page without the form: the content of its main replaces the form', async ({ page }) => {
  await loadForm(page, FORM(html('<!doctype html><title>Thanks</title><header id="chrome">Site</header><main><h1 id="h">Thanks</h1><p id="msg">We have your message.</p></main>')));
  await page.click('#go');
  await expect(page.locator('#msg')).toHaveText('We have your message.');
  await expect(page.locator('#f')).toHaveCount(0);
  await expect(page.locator('#chrome')).toHaveCount(0);
  await expect(page.locator('#h')).toBeFocused();
});

test('[F-R2] a fragment: all of it replaces the form', async ({ page }) => {
  await loadForm(page, FORM(html('<p id="msg" role="status">Saved.</p>')));
  await page.click('#go');
  await expect(page.locator('#msg')).toBeFocused();
  await expect(page.locator('#f')).toHaveCount(0);
});

test('[F-R1] the element with the form\'s id replaces it, whatever kind of element it is', async ({ page }) => {
  await loadForm(page, FORM(html('<main><h1>Other</h1><section id="f"><h2 id="done">Saved</h2></section></main>', '201')));
  await page.click('#go');
  await expect(page.locator('section#f #done')).toBeFocused();
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.locator('h1')).toHaveCount(0);
});

test('[F-O4 F-R2] a 2xx page with nothing in it is an acceptance: the form stays and says so', async ({ page }) => {
  for (const body of ['', '   \n ', '<!doctype html><html><head><title>OK</title></head><body><main>  </main></body></html>', '<script>window.ran = true</script><!-- nothing -->']) {
    await loadForm(page, FORM(html(body)).replace('</form>', '<p data-form-success hidden>Saved.</p></form>'));
    await page.click('#go');
    await expect(page.locator('#f')).toHaveAttribute('data-success', '');
    await expect(page.locator('#f [data-form-success]')).toBeVisible();
    await expect(page.locator('#t')).toHaveValue('T');
  }
});

for (const [title, status, state] of [['[F-R3 F-O8] a 500 page', '500', 'failure'], ['[F-R3 F-O6] a login page sent with 401', '401', 'denied']]) {
  test(`${title} is not rendered over what the user entered`, async ({ page }) => {
    await loadForm(page, FORM(html('<main><h1 id="other">Not the form</h1></main>', status)));
    await page.fill('#t', 'my text');
    await page.click('#go');
    await expect(page.locator('#f')).toHaveAttribute('data-error', state);
    await expect(page.locator('#t')).toHaveValue('my text');
    await expect(page.locator('#other')).toHaveCount(0);
  });
}

test('[F-R4] script elements in the response are taken out', async ({ page }) => {
  // A script that arrives this way would not run in any case. What this
  // pins is that none is left in the page for anything else to find.
  await loadForm(page, FORM(html('<p id="msg">ok</p><script>window.ran = true</script><section><script type="module">window.ran = true</script></section>')));
  await page.click('#go');
  await expect(page.locator('#msg')).toBeVisible();
  await expect(page.locator('main script')).toHaveCount(0);
});

test('[F-O3] HTML that holds the form is rendered at any status', async ({ page }) => {
  for (const status of ['400', '409', '500']) {
    await loadForm(page, FORM(html(`<form id="f" action="/__form/ok" method="post" data-submit="fetch"><p id="msg" role="alert">Answered ${status}.</p><button id="go">Send</button></form>`, status)));
    await page.click('#go');
    await expect(page.locator('#f #msg')).toHaveText(`Answered ${status}.`);
  }
});

test('[F-O10] a refusal from another origin is not rendered either: its status decides', async ({ page }) => {
  await page.route('https://other.example/**', (route) => route.fulfill({
    status: 422, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' },
    body: '<form id="f"><p id="msg">theirs</p></form>' }));
  await loadForm(page, FORM('https://other.example/save'));
  await page.fill('#t', 'my text');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#msg')).toHaveCount(0);
  await expect(page.locator('#t')).toHaveValue('my text');
});

test('[F-O2] a followed redirect that ends on a page is followed in every mode, data-response="json" too', async ({ page }) => {
  await loadForm(page, FORM('/__form/redirect?to=/__form/landed', 'data-response="json"'));
  await page.click('#go');
  await page.waitForURL('**/__form/landed');
});

test('[F-R4] what a page keeps for browsers without script stays out of the form', async ({ page }) => {
  await loadForm(page, FORM(html(`<form id="f" action="/__form/ok" method="post" data-submit="fetch">
    <label for="t">Title</label><input id="t" name="t" value="again">
    <noscript><input type="hidden" name="nojs" value="1"><p id="ns">Script is off.</p></noscript>
    <button id="go">Send</button></form>`, '422')));
  await page.click('#go');
  await expect(page.locator('#t')).toHaveValue('again');
  await expect(page.locator('#ns')).toHaveCount(0);
  expect(await page.evaluate(() => new FormData(/** @type {HTMLFormElement} */ (document.getElementById('f'))).has('nojs'))).toBe(false);
});

test('[F-O10] HTML from another origin is not rendered', async ({ page }) => {
  await page.route('https://other.example/**', (route) => route.fulfill({
    status: 200, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: '<main><p id="msg">theirs</p></main>' }));
  await loadForm(page, FORM('https://other.example/save'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#msg')).toHaveCount(0);
});

test('[F-O3] with data-response="json" HTML is not rendered', async ({ page }) => {
  await loadForm(page, FORM(html('<main><p id="msg">page</p></main>'), 'data-response="json"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#msg')).toHaveCount(0);
});

test('[F-R1] a form with a control named id is still found by its own id', async ({ page }) => {
  await loadForm(page, FORM(html('<form id="f"><p id="msg">Re-rendered</p></form>', '422')).replace('<button', '<input type="hidden" name="id" value="9"><button'));
  await page.click('#go');
  await expect(page.locator('#f #msg')).toHaveText('Re-rendered');
});

test('[F-O9] a redirect back to the form page re-renders it in place, with one request', async ({ page }) => {
  await openProfile(page);
  await page.evaluate(() => document.getElementById('profile').setAttribute('action', '/__form/redirect?to=/__form/contract/form'));
  const sent = recordRequests(page);
  let loads = 0;
  page.on('load', () => { loads += 1; });
  await page.fill('#profile [name="name"]', 'Ada');
  await page.click('#go');
  await expect.poll(() => sent.filter((r) => r.path === '/__form/contract/form').length).toBe(1);
  await expect(page.locator('#profile [name="name"]')).toHaveValue('');
  expect(loads).toBe(0);
});

test('[F-O9 F-S3] a redirect back to the form page is not taken as acceptance: the draft stays, and comes back into the form', async ({ page }) => {
  const stored = () => page.evaluate(() => localStorage.getItem('vb:autosave:back-2'));
  await serveSource(page);
  await page.goto('/__form/back?key=back-2');
  await page.waitForSelector('form[data-vb-enhanced][data-autosave-init]', { state: 'attached' });
  await page.fill('#note', 'Half a page of work');
  await expect.poll(stored).toContain('Half a page of work');
  await page.evaluate(() => {
    /** @type {any} */ (window).before = true;
    /** @type {any} */ (document.getElementById('f')).first = true;
  });
  await page.click('#go');
  // A new form, in the same page: nothing loaded again.
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (document.getElementById('f')).first)).toBeUndefined();
  expect(await page.evaluate(() => /** @type {any} */ (window).before)).toBe(true);
  // The page the redirect led to has an empty form. The user's work is in the draft.
  await expect(page.locator('#note')).toHaveValue('Half a page of work');
  await page.waitForTimeout(200);
  expect(await stored()).toContain('Half a page of work');
});

test('[F-S3] type, then send at once: the draft that comes back after a redirect holds the last words too', async ({ page }) => {
  await serveSource(page);
  await page.goto('/__form/back?key=back-fast');
  await page.waitForSelector('form[data-vb-enhanced][data-autosave-init]', { state: 'attached' });
  await page.evaluate(() => { /** @type {any} */ (document.getElementById('f')).first = true; });
  await page.fill('#note', 'Half a page of work');
  // No pause: the save that follows typing by half a second has not happened yet.
  await page.click('#go');
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (document.getElementById('f')).first)).toBeUndefined();
  await expect(page.locator('#note')).toHaveValue('Half a page of work');
});

test('[F-S3] a 2xx re-render clears a saved draft; a 422 re-render keeps it', async ({ page }) => {
  const draft = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('rerender-draft')).length);
  const form = (status) => FORM(html('<form id="f"><p id="msg">Again</p></form>', status), 'data-autosave="rerender-draft"');
  for (const [status, left] of [['422', 1], ['200', 0]]) {
    await loadForm(page, form(status), 'form[data-autosave-init]');
    await page.fill('#t', 'draft text');
    await expect.poll(draft).toBe(1);
    await page.click('#go');
    await expect(page.locator('#f #msg')).toBeVisible();
    await expect.poll(draft).toBe(left);
  }
});

// ── A saved draft and the form the server rendered ───────────────────

const DRAFTED = ({ value = '', error = '', action }) => `<form id="f" action="${action}" method="post" data-validate data-submit="fetch" data-autosave="again-draft">
  <form-field${error ? ' data-invalid' : ''}><label for="name">Name</label>
    <input id="name" name="name" value="${value}"${error ? ' aria-invalid="true" aria-describedby="name-error"' : ''}>
    <output id="name-error" class="error" for="name">${error}</output></form-field>
  <button id="go">Send</button></form>`;
const DRAFT_READY = 'form[data-autosave-init] form-field[data-upgraded]';
const storedDraft = (page) => page.evaluate(() => localStorage.getItem('vb:autosave:again-draft'));
/** Count the times a draft is put back, and mark the form so that a new one can be told from it. */
const watchRestores = (page) => page.evaluate(() => {
  /** @type {any} */ (window).restores = 0;
  document.addEventListener('autosave:restore', () => { /** @type {any} */ (window).restores += 1; });
  /** @type {any} */ (document.getElementById('f')).first = true;
});
const arrived = (page) => expect.poll(() => page.evaluate(() => /** @type {any} */ (document.getElementById('f')).first)).toBeUndefined();

test('[F-K1 F-S3] a draft is not put back over a form the server has just rendered: its values and its messages stand', async ({ page }) => {
  // The server renders the form again with what it was sent, trimmed, and says what is wrong with it.
  await page.route('**/__form/again', (route) => route.fulfill({
    status: 422, contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><title>Profile</title><main>${DRAFTED({ value: 'ada', error: 'That name is taken.', action: '/__form/again' })}</main>`,
  }));
  await loadForm(page, DRAFTED({ action: '/__form/again' }), DRAFT_READY);
  await page.fill('#name', '  ada  ');
  await expect.poll(() => storedDraft(page)).toContain('  ada  ');
  await watchRestores(page);
  await page.click('#go');
  await arrived(page);
  await expect(page.locator('#name-error')).toHaveText('That name is taken.');
  await page.waitForTimeout(300);
  await expect(page.locator('#name')).toHaveValue('ada');
  await expect(page.locator('#name-error')).toHaveText('That name is taken.');
  expect(await page.evaluate(() => /** @type {any} */ (window).restores)).toBe(0);
  // The draft is still the user's own words, for a later visit.
  expect(await storedDraft(page)).toContain('  ada  ');
});

test('[F-K1] after a redirect back, a draft that says what the page already says changes nothing: the server\'s message stays', async ({ page }) => {
  // The page the redirect leads to has the old input and the error, as a server that flashes them renders it.
  const flashed = html(`<!doctype html><title>Profile</title><main>${DRAFTED({ value: 'ada', error: 'That name is taken.', action: '/__form/ok' })}</main>`);
  await loadForm(page, DRAFTED({ action: `/__form/redirect?to=${encodeURIComponent(flashed)}` }), DRAFT_READY);
  await page.fill('#name', 'ada');
  await expect.poll(() => storedDraft(page)).toContain('ada');
  await watchRestores(page);
  await page.click('#go');
  await arrived(page);
  await expect(page.locator('#name-error')).toHaveText('That name is taken.');
  await page.waitForTimeout(300);
  await expect(page.locator('#name-error')).toHaveText('That name is taken.');
  await expect(page.locator('#name')).toHaveAttribute('aria-invalid', 'true');
  expect(await page.evaluate(() => /** @type {any} */ (window).restores)).toBe(0);
});

test('[F-S3] an accepted form that arrives fresh stays fresh: the draft it cleared is not put back into it', async ({ page }) => {
  await page.route('**/__form/again', (route) => route.fulfill({
    status: 200, contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><title>Profile</title><main>${DRAFTED({ action: '/__form/again' })}</main>`,
  }));
  await loadForm(page, DRAFTED({ action: '/__form/again' }), DRAFT_READY);
  await page.fill('#name', 'ada');
  await expect.poll(() => storedDraft(page)).toContain('ada');
  await watchRestores(page);
  await page.click('#go');
  await arrived(page);
  await expect.poll(() => storedDraft(page)).toBeNull();
  await page.waitForTimeout(300);
  await expect(page.locator('#name')).toHaveValue('');
  expect(await page.evaluate(() => /** @type {any} */ (window).restores)).toBe(0);
});

test('[F-V2] a listener that cancels vb:response renders the page itself: the form is not replaced', async ({ page }) => {
  await loadForm(page, FORM(html('<main><p id="msg">Thanks</p></main>')));
  const seen = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb:response', (event) => {
    event.preventDefault();
    resolve(/** @type {CustomEvent} */ (event).detail.outcome);
  }, { once: true })));
  await page.click('#go');
  expect(await seen).toBe('content');
  await page.waitForTimeout(200);
  await expect(page.locator('#f')).toHaveCount(1);
  await expect(page.locator('#msg')).toHaveCount(0);
});

// ── A form with no id cannot find itself in the answer ───────────────

const NO_ID = (action) => FORM(action).replace(' id="f"', '');
const SEARCH = '<header><form action="/search"><input name="q" aria-label="Search"></form></header>';
const hints = (page) => {
  /** @type {string[]} */
  const lines = [];
  page.on('console', (message) => { if (message.type() === 'warning' && /has no id/.test(message.text())) lines.push(message.text()); });
  return lines;
};
/** Answer /__form/again with a page that holds a form posting to that same address: the form, rendered again. */
const again = (page, status, inner) => page.route('**/__form/again', (route) => route.fulfill({
  status, contentType: 'text/html; charset=utf-8',
  body: `<!doctype html><title>Profile</title>${SEARCH}<main><h1>Profile</h1><form action="/__form/again" method="post" data-submit="fetch">${inner}</form></main>`,
}));

test('[F-R1 F-R3] a form with no id is not found in a refusal the server rendered: a failure, and the console says why', async ({ page }) => {
  const said = hints(page);
  await again(page, 422, '<p id="msg">Enter your name.</p>');
  await loadForm(page, NO_ID('/__form/again'));
  await page.fill('#t', 'my text');
  await page.click('#go');
  await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#t')).toHaveValue('my text');
  await expect(page.locator('#msg')).toHaveCount(0);
  expect(said).toHaveLength(1);
  expect(said[0]).toContain('was not shown');
  // Said once for a page, however often it happens.
  await page.click('#go');
  await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
  expect(said).toHaveLength(1);
});

test('[F-R2] a form with no id and a 2xx page that holds it again: the page is shown, and the console says what an id would do', async ({ page }) => {
  const said = hints(page);
  await again(page, 200, '<p id="msg">Saved.</p>');
  await loadForm(page, NO_ID('/__form/again'));
  await page.click('#go');
  await expect(page.locator('#msg')).toHaveText('Saved.');
  expect(said).toHaveLength(1);
  expect(said[0]).toContain('<main>');
});

test('[F-R2] a form with no id is known again by where it posts, however the page that comes back writes the address', async ({ page }) => {
  const said = hints(page);
  // The page that answers writes the action relative to itself: "save" there is /__form/rel/save.
  await page.route('**/__form/rel/save', (route) => route.fulfill({
    status: 200, contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><title>Profile</title>${SEARCH}<main><form action="save" method="post" data-submit="fetch"><p id="msg">Saved.</p><button id="go">Send</button></form></main>`,
  }));
  await loadForm(page, NO_ID('/__form/rel/save'));
  await page.click('#go');
  await expect(page.locator('#msg')).toHaveText('Saved.');
  // It is the form again: the console says what an id would do, and the form is the server's answer.
  expect(said).toHaveLength(1);
  await expect(page.locator('main form')).toHaveAttribute('data-vb-rerendered', '');
});

test('a form with no id needs none for a confirmation page, a redirect or an error page: the console is quiet', async ({ page }) => {
  const said = hints(page);
  // Another form in the page (a search box in its header) is not this form.
  await loadForm(page, NO_ID(html(`${SEARCH}<main><h1 id="h">Thanks</h1></main>`)));
  await page.click('#go');
  await expect(page.locator('#h')).toBeFocused();

  await loadForm(page, NO_ID(html(`${SEARCH}<main><h1>Server error</h1></main>`, '500')));
  await page.click('#go');
  await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');

  await serveSource(page);
  await page.goto('/__form/back?key=quiet&id=');
  await page.waitForSelector('form[data-vb-enhanced]');
  await page.evaluate(() => { /** @type {any} */ (window).before = true; });
  await page.click('#go');
  await page.waitForFunction(() => !(/** @type {any} */ (window).before) && !!document.querySelector('form[data-vb-enhanced]'));
  expect(said).toEqual([]);
});

// ── Where focus goes (F-R5) ──────────────────────────────────────────

const AGAIN = (inner, status = '422') => html(`<form id="f" action="/__form/ok" method="post" data-submit="fetch">${inner}<button id="go">Send</button></form>`, status);

test('[F-R5] with no summary, focus goes to the first control marked invalid', async ({ page }) => {
  await loadForm(page, FORM(AGAIN(`<h2>Profile</h2><label for="a">A</label><input id="a" name="a" autofocus>
    <label for="b">B</label><input id="b" name="b" aria-invalid="true"><label for="c">C</label><input id="c" name="c" aria-invalid="true">`)));
  await page.click('#go');
  await expect(page.locator('#b')).toBeFocused();
});

test('[F-R5] a summary that is hidden or lists nothing is passed over', async ({ page }) => {
  await loadForm(page, FORM(AGAIN(`<section data-form-summary role="alert" tabindex="-1" hidden><h2 data-summary-heading></h2><ul data-summary-list></ul></section>
    <label for="b">B</label><input id="b" name="b" aria-invalid="true">`)));
  await page.click('#go');
  await expect(page.locator('#b')).toBeFocused();
});

test('[F-R5] failing those, an element with autofocus; failing that, the first heading or status region', async ({ page }) => {
  // A form the server took and rendered again: there is no error to point at.
  await loadForm(page, FORM(AGAIN('<h2 id="h">Profile</h2><label for="a">A</label><input id="a" name="a"><label for="b">B</label><input id="b" name="b" autofocus>', '200')));
  await page.click('#go');
  await expect(page.locator('#b')).toBeFocused();

  await loadForm(page, FORM(AGAIN('<p>Intro</p><h2 id="h">Profile</h2><label for="a">A</label><input id="a" name="a">', '200')));
  await page.click('#go');
  await expect(page.locator('#h')).toBeFocused();
  await expect(page.locator('#h')).toHaveAttribute('tabindex', '-1');

  // A heading or a status region with nothing in it says nothing: it is passed over.
  await loadForm(page, FORM(AGAIN('<p role="status"></p><h2></h2><h3 id="h3">Details</h3><label for="a">A</label><input id="a" name="a">', '200')));
  await page.click('#go');
  await expect(page.locator('#h3')).toBeFocused();
});

test('[F-R5] with none of those, focus is not left on nothing: it goes to the first thing that arrived', async ({ page }) => {
  await loadForm(page, FORM(html('<p id="msg">Thanks. We have it.</p><p>More.</p>')));
  await page.click('#go');
  await expect(page.locator('#msg')).toBeFocused();
});

// ── The summary a server renders ─────────────────────────────────────

const SUMMARY = (attrs, items) => `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
  <section data-form-summary role="alert" tabindex="-1"${attrs}><h2 data-summary-heading>${items ? 'Please fix 1 error:' : ''}</h2><ul data-summary-list>${items}</ul></section>
  <form-field${items ? ' data-invalid' : ''}><label for="name">Name</label><input id="name" name="name"${items ? ' aria-invalid="true" aria-describedby="name-error"' : ''}>
    <output id="name-error" class="error" for="name">${items ? 'Enter your name.' : ''}</output></form-field>
  <button id="go">Send</button></form>`;
const ITEM = '<li><a href="#name">Name: Enter your name.</a></li>';
const box = (page) => page.locator('[data-form-summary]').evaluate((el) => {
  const style = getComputedStyle(el);
  return { shown: style.display !== 'none' && style.opacity === '1', tall: el.getBoundingClientRect().height > 40 };
});

test('a summary the server rendered can be seen with script off', async ({ browser }) => {
  const { page, context } = await loadFormNoScript(browser, SUMMARY('', ITEM));
  expect(await box(page)).toEqual({ shown: true, tall: true });
  await context.close();
});

test('with script off, a summary that lists nothing shows nothing, hidden or not', async ({ browser }) => {
  for (const attrs of [' hidden', '']) {
    const { page, context } = await loadFormNoScript(browser, SUMMARY(attrs, ''));
    expect(await box(page)).toEqual({ shown: false, tall: false });
    await context.close();
  }
});

test('a summary the server rendered can be seen once the form is enhanced, and its links work', async ({ page }) => {
  await loadForm(page, SUMMARY('', ITEM), 'form[data-vb-enhanced] form-field[data-upgraded]');
  await expect.poll(() => box(page)).toEqual({ shown: true, tall: true });
  await page.click('[data-form-summary] a');
  await expect(page.locator('#name')).toBeFocused();
});

test('the server\'s summary is the server\'s: it stays as it is until the form is submitted again', async ({ page }) => {
  await loadForm(page, SUMMARY('', ITEM), 'form[data-vb-enhanced] form-field[data-upgraded]');
  await page.fill('#name', 'Ada');
  await page.locator('#name').blur();
  await expect(page.locator('#name-error')).toHaveText('');
  await expect(page.locator('[data-summary-list] li')).toHaveText(['Name: Enter your name.']);
  expect(await box(page)).toEqual({ shown: true, tall: true });
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('[data-form-summary]')).toBeHidden();
});

test('an enhanced form\'s own summary still waits for an error before it shows', async ({ page }) => {
  await loadForm(page, SUMMARY(' hidden', '').replace('name="name"', 'name="name" required'), 'form[data-vb-enhanced] form-field[data-upgraded]');
  await expect(page.locator('[data-form-summary]')).toBeHidden();
  await page.click('#go');
  await expect(page.locator('[data-form-summary]')).toBeFocused();
  await expect.poll(() => box(page)).toEqual({ shown: true, tall: true });
});

// ── How the answer is read ───────────────────────────────────────────

test('[F-R1] an answer in another encoding is read as the browser would read the page', async ({ page, browserName }) => {
  const body = '<form id="f" action="/__form/ok" method="post" data-submit="fetch"><p id="msg">Grüße prüfen</p><button id="go">Send</button></form>';
  for (const [type, bytes] of [
    ['text/html; charset=iso-8859-1', Buffer.from(body, 'latin1')],
    ['text/html', Buffer.from(`<!doctype html><meta charset="windows-1252">${body}`, 'latin1')],
  ]) {
    if (browserName === 'webkit') {
      // Playwright's WebKit route.fulfill strips `; charset=...` from Content-Type
      // headers, so return a real WHATWG Response with the exact header and bytes.
      await loadForm(page, FORM('/__form/latin'));
      await page.evaluate(({ ct, raw }) => {
        const origFetch = window.fetch.bind(window);
        window.fetch = (input, init) => {
          const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
          if (url.includes('/__form/latin')) {
            const res = new Response(new Uint8Array(raw), { status: 422, headers: { 'content-type': ct } });
            Object.defineProperty(res, 'url', { value: new URL('/__form/latin', location.href).href });
            return Promise.resolve(res);
          }
          return origFetch(input, init);
        };
      }, { ct: /** @type {string} */ (type), raw: [.../** @type {Buffer} */ (bytes)] });
    } else {
      await page.unroute('**/__form/latin');
      await page.route('**/__form/latin', (route) => route.fulfill({ status: 422, headers: { 'content-type': /** @type {string} */ (type) }, body: /** @type {Buffer} */ (bytes) }));
      await loadForm(page, FORM('/__form/latin'));
    }
    await page.click('#go');
    await expect(page.locator('#f #msg')).toHaveText('Grüße prüfen');
  }
});

const xhtml = (inner) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Again</title></head><body><main>${inner}</main></body></html>`;

test('[F-R1] an XHTML answer is parsed as XML: an empty element written short does not swallow the rest of the form', async ({ page }) => {
  await page.route('**/__form/xhtml', (route) => route.fulfill({
    status: 422, headers: { 'content-type': 'application/xhtml+xml; charset=utf-8' },
    body: xhtml('<form id="f" action="/__form/ok" method="post" data-submit="fetch"><textarea id="note" name="note"/><p id="msg">Enter a note.</p><button id="go">Send</button></form>'),
  }));
  await loadForm(page, FORM('/__form/xhtml'));
  await page.click('#go');
  await expect(page.locator('#f #msg')).toHaveText('Enter a note.');
  await expect(page.locator('#f > #go')).toHaveCount(1);
  expect(await page.locator('#note').evaluate((el) => el instanceof HTMLTextAreaElement)).toBe(true);
  // The form that arrived is a working form.
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
});

test('[F-R3] XHTML that is not well formed is not rendered: the status decides', async ({ page }) => {
  await page.route('**/__form/xhtml-bad', (route) => route.fulfill({
    status: 422, headers: { 'content-type': 'application/xhtml+xml' },
    body: '<html xmlns="http://www.w3.org/1999/xhtml"><body><form id="f"><p id="msg">not closed</form></body></html>',
  }));
  await loadForm(page, FORM('/__form/xhtml-bad'));
  await page.fill('#t', 'my text');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#t')).toHaveValue('my text');
  await expect(page.locator('#msg')).toHaveCount(0);
});

test('an answer the page may not parse (a Trusted Types policy) is not rendered: the status decides, and the form is given back', async ({ page }) => {
  /** @type {string[]} */
  const warned = [];
  page.on('console', (message) => { if (message.type() === 'warning') warned.push(message.text()); });
  for (const [status, state] of [['200', 'data-success'], ['422', 'data-error']]) {
    await loadForm(page, FORM(html('<form id="f"><p id="msg">Again</p></form>', status)));
    await page.evaluate(() => {
      /** @type {any} */ (window).DOMParser = class {
        parseFromString() { throw new TypeError('This document requires \'TrustedHTML\' assignment.'); }
      };
    });
    await page.click('#go');
    await expect(page.locator('#f')).toHaveAttribute(state, /.*/);
    await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
    await expect(page.locator('#msg')).toHaveCount(0);
  }
  expect(warned.filter((line) => /could not be parsed/.test(line))).toHaveLength(2);
});

test('[F-R3] a form whose id the answer does not hold, though it holds the form: not rendered, and the console says why', async ({ page }) => {
  /** @type {string[]} */
  const said = [];
  page.on('console', (message) => { if (message.type() === 'warning' && /id="f"/.test(message.text())) said.push(message.text()); });
  await again(page, 422, '<p id="msg">Enter a title.</p>');
  await loadForm(page, FORM('/__form/again'));
  await page.fill('#t', 'my text');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#t')).toHaveValue('my text');
  await expect(page.locator('#msg')).toHaveCount(0);
  expect(said).toHaveLength(1);
  expect(said[0]).toContain('was not shown');
  // A page that holds neither the id nor the form (a proxy's error page) is nobody's mistake.
  await loadForm(page, FORM(html(`${SEARCH}<main><h1>Server error</h1></main>`, '500')));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  expect(said).toHaveLength(1);
});

// ── Marks the server rendered, outside <form-field> ──────────────────

const GROUP = (attrs) => `<form id="f" action="/__form/ok" method="post" ${attrs}>
  <fieldset id="lists" data-invalid><legend>Lists</legend>
    <label><input type="checkbox" id="a" name="lists" value="a"> A</label><label><input type="checkbox" name="lists" value="b"> B</label>
    <output>Choose at least one list.</output></fieldset>
  <button id="go">Send</button></form>`;

for (const attrs of ['data-validate data-submit="fetch"', 'data-submit="fetch"']) {
  test(`a group the server marked invalid does not stop the next submit (${attrs})`, async ({ page }) => {
    await loadForm(page, GROUP(attrs));
    await page.click('#go');
    await expect(page.locator('#f')).toHaveAttribute('data-success', '');
    await expect(page.locator('#lists')).not.toHaveAttribute('data-invalid', /.*/);
  });
}

test('a group the server marked invalid loses the mark and its message when the user changes the group', async ({ page }) => {
  await loadForm(page, GROUP('data-validate data-submit="fetch"'));
  await page.check('#a');
  await expect(page.locator('#lists')).not.toHaveAttribute('data-invalid', /.*/);
  await expect(page.locator('#lists > output')).toHaveText('');
});

test('a group the coordinator judges is still judged by it, whatever mark it arrived with', async ({ page }) => {
  await loadForm(page, GROUP('data-validate data-submit="fetch"').replace('data-invalid>', 'data-invalid data-min-checked="1">'));
  const sent = recordRequests(page);
  await page.click('#go');
  await page.waitForTimeout(200);
  expect(sent.filter((r) => r.method === 'POST')).toHaveLength(0);
  await expect(page.locator('#lists')).toHaveAttribute('data-invalid', '');
  await page.check('#a');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
});

test('a control the server marked invalid, outside a form-field, loses the mark at an edit and at the next submit', async ({ page }) => {
  await loadForm(page, `<form id="f" action="${answer({ status: '500' })}" method="post" data-submit="fetch">
    <label for="t">Title</label><input id="t" name="t" value="x" aria-invalid="true" aria-describedby="t-error"><output id="t-error" class="error">That title is taken.</output>
    <label for="u">Other</label><input id="u" name="u" value="y" aria-invalid="true">
    <button id="go">Send</button></form>`);
  await page.fill('#t', 'another');
  await expect(page.locator('#t')).not.toHaveAttribute('aria-invalid', /.*/);
  await expect(page.locator('#t-error')).toHaveText('');
  await expect(page.locator('#u')).toHaveAttribute('aria-invalid', 'true');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#u')).not.toHaveAttribute('aria-invalid', /.*/);
});

test('a form-level error the server rendered is about the last attempt: it is not the standing text for a later failure', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '500' })).replace('<label', '<p data-form-error role="alert">That coupon has expired.</p><label'));
  await expect(page.locator('#f [data-form-error]')).toHaveText('That coupon has expired.');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Something went wrong. Please try again.');
});

// ── Accepted, or refused? The status is not all an answer says ───────

const UPLOAD = (action) => FORM(action, 'enctype="multipart/form-data" data-autosave="said-draft"')
  .replace('<button', '<input type="file" id="doc" name="doc" aria-label="File"><button');
const FILE = { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') };
const drafts = (page, key) => page.evaluate((k) => Object.keys(localStorage).filter((name) => name.includes(k)).length, key);
/** Mark the form, so that the one that arrives can be told from it. */
const mark = (page) => page.evaluate(() => { /** @type {any} */ (document.getElementById('f')).first = true; });

const SAYS = {
  'a control marked invalid': '<label for="t">Title</label><input id="t" name="t" aria-invalid="true">',
  'a field marked invalid': '<form-field data-invalid><label for="t">Title</label><input id="t" name="t"><output class="error" for="t">Enter a title.</output></form-field>',
  'a summary that lists errors': '<section data-form-summary role="alert" tabindex="-1"><h2 data-summary-heading>Please fix 1 error:</h2><ul data-summary-list><li><a href="#t">Title: Enter a title.</a></li></ul></section><label for="t">Title</label><input id="t" name="t">',
  'a form-level error that is shown': '<p data-form-error role="alert">That coupon has expired.</p><label for="t">Title</label><input id="t" name="t">',
};

for (const [what, inner] of Object.entries(SAYS)) {
  test(`[F-R6 F-S3] a form that comes back with ${what} was refused, whatever its status: the file and the draft stay`, async ({ page }) => {
    const back = `<form id="f" action="/__form/ok" method="post" enctype="multipart/form-data" data-submit="fetch">${inner}<input type="file" id="doc" name="doc" aria-label="File"><button id="go">Send</button></form>`;
    await loadForm(page, UPLOAD(html(back, '200')), 'form[data-autosave-init]');
    await page.fill('#t', 'draft text');
    await expect.poll(() => drafts(page, 'said-draft')).toBe(1);
    await page.setInputFiles('#doc', FILE);
    await mark(page);
    await page.click('#go');
    await arrived(page);
    expect(await page.locator('#doc').evaluate((el) => /** @type {HTMLInputElement} */ (el).files?.[0]?.name)).toBe('note.txt');
    await page.waitForTimeout(200);
    expect(await drafts(page, 'said-draft')).toBe(1);
  });
}

const SIGN_IN = '<!doctype html><title>Sign in</title><main><h1 id="h">Sign in</h1><form action="/login" method="post"><label for="pw">Password</label><input id="pw" type="password" name="password"><button>Sign in</button></form></main>';

test('[F-S3] a 2xx page that asks for a password is not the server taking the data: the draft is kept', async ({ page }) => {
  await loadForm(page, FORM(html(SIGN_IN), 'data-autosave="signin-draft"'), 'form[data-autosave-init]');
  await page.fill('#t', 'Half a page of work');
  await expect.poll(() => drafts(page, 'signin-draft')).toBe(1);
  await page.click('#go');
  await expect(page.locator('#h')).toBeFocused();
  await page.waitForTimeout(200);
  expect(await drafts(page, 'signin-draft')).toBe(1);
});

test('[F-S3] a redirect that ends on a page asking for a password is followed, and the draft is kept', async ({ page }) => {
  await loadForm(page, FORM(`/__form/redirect?to=${encodeURIComponent(html(SIGN_IN))}`, 'data-autosave="bounced-draft"'), 'form[data-autosave-init]');
  await page.fill('#t', 'Half a page of work');
  await expect.poll(() => drafts(page, 'bounced-draft')).toBe(1);
  await page.click('#go');
  await page.waitForURL('**/__form/answer**');
  expect(await drafts(page, 'bounced-draft')).toBe(1);
});

test('[F-R3] a refusal that brings the form back and says nothing: the form says it, by the status, and focus goes there', async ({ page }) => {
  const bare = (status) => html('<form id="f" action="/__form/ok" method="post" data-submit="fetch"><h2>Profile</h2><label for="t">Title</label><input id="t" name="t" value="again"><button id="go">Send</button></form>', status);
  for (const [status, state, text] of [
    ['422', 'invalid', 'This was not accepted. Check what you entered and try again.'],
    ['403', 'denied', 'This was refused. You may need to sign in again.'],
    ['500', 'failure', 'Something went wrong. Please try again.'],
  ]) {
    await loadForm(page, FORM(bare(status)));
    await mark(page);
    await page.click('#go');
    await arrived(page);
    await expect(page.locator('#f')).toHaveAttribute('data-error', state);
    await expect(page.locator('#f [data-form-error]')).toHaveText(text);
    await expect(page.locator('#f [data-form-error]')).toBeFocused();
    await expect(page.locator('#t')).toHaveValue('again');
  }
});

test('[F-R3] a refusal that says what is wrong in its own way is left to say it', async ({ page }) => {
  await loadForm(page, FORM(html('<form id="f" action="/__form/ok" method="post" data-submit="fetch"><p id="said" role="alert">That email and password do not match.</p><label for="t">Title</label><input id="t" name="t"><button id="go">Send</button></form>', '422')));
  await mark(page);
  await page.click('#go');
  await arrived(page);
  await expect(page.locator('#said')).toBeFocused();
  await expect(page.locator('#f [data-form-error]')).toHaveCount(0);
});

// ── After the swap ───────────────────────────────────────────────────

test('[F-R7] vb:rerender fires on what arrived, with the form that went and the form that took its place', async ({ page }) => {
  const watch = () => page.evaluate(() => {
    const old = document.getElementById('f');
    return new Promise((resolve) => document.addEventListener('vb:rerender', (event) => {
      const d = /** @type {CustomEvent} */ (event).detail;
      const target = /** @type {Element} */ (event.target);
      resolve({
        target: target.id, inPage: target.isConnected, old: d.form === old, oldInPage: d.form.isConnected,
        replacement: d.replacement === null ? null : d.replacement === target, status: d.response.status,
        bubbles: event.bubbles, cancelable: event.cancelable, keys: Object.keys(d).sort(),
      });
    }, { once: true }));
  });

  await loadForm(page, FORM(html('<form id="f" action="/__form/ok" method="post" data-submit="fetch"><p id="msg">Again</p><button id="go">Send</button></form>', '422')));
  let seen = watch();
  await page.click('#go');
  expect(await seen).toEqual({ target: 'f', inPage: true, old: true, oldInPage: false, replacement: true, status: 422, bubbles: true, cancelable: false, keys: ['form', 'replacement', 'response'] });

  // A page that takes the form's place without holding it: there is no form to hand things on to.
  await loadForm(page, FORM(html('<main><h1 id="h">Thanks</h1><p>We have it.</p></main>')));
  seen = watch();
  await page.click('#go');
  expect(await seen).toMatchObject({ target: 'h', inPage: true, old: true, oldInPage: false, replacement: null, status: 200 });
});

const PROTECTED = (action, extra = '') => `<form id="f" action="${action}" method="post" data-submit="fetch" data-bot-protection data-turnstile-sitekey="site-key">
  ${extra}<label for="t">Title</label><input id="t" name="t"><button id="go">Send</button></form>`;

test('[F-R7] bot protection takes what it learned to the form that arrives: a person who sends it at once is not taken for a bot', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, PROTECTED(html(PROTECTED('/__form/ok', '<p role="alert">Add a longer title.</p>'), '422')), 'form[data-vb-enhanced][data-bot-enhanced]');
  await page.evaluate(() => {
    /** @type {any} */ (window).blocked = 0;
    document.addEventListener('vb:botblocked', () => { /** @type {any} */ (window).blocked += 1; });
  });
  await page.click('#t');
  await page.keyboard.type('Hi');
  await page.clock.fastForward(4000);
  await mark(page);
  await page.click('#go');
  await arrived(page);
  // The form that arrived, sent as soon as the message has been read.
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  expect(await page.evaluate(() => /** @type {any} */ (window).blocked)).toBe(0);
});

test('[F-R7] a challenge the first form had is set up again in the form that arrives', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, PROTECTED(html(PROTECTED('/__form/ok', '<p role="alert">Add a longer title.</p>'), '422')), 'form[data-vb-enhanced][data-bot-enhanced]');
  await page.click('#t');
  await page.keyboard.type('Hi');
  await page.clock.fastForward(4000);
  // As after an escalation: the script is in the page, and the form has its widget.
  await page.evaluate(() => {
    document.head.dataset.cfTurnstileLoaded = '';
    /** @type {any} */ (window).rendered = [];
    /** @type {any} */ (window).turnstile = { render: (el, options) => /** @type {any} */ (window).rendered.push([el.parentElement?.id, options.sitekey]) };
    const widget = Object.assign(document.createElement('div'), { className: 'cf-turnstile' });
    /** @type {HTMLElement} */ (document.getElementById('f')).append(widget);
  });
  await mark(page);
  await page.click('#go');
  await arrived(page);
  await expect(page.locator('#f .cf-turnstile')).toHaveCount(1);
  expect(await page.evaluate(() => /** @type {any} */ (window).rendered)).toEqual([['f', 'site-key']]);
});

test('[F-R5] an answer that is only text is shown as a status, and focus goes to it', async ({ page }) => {
  await loadForm(page, FORM(html('Thanks, we have it.')));
  await page.click('#go');
  const status = page.locator('main p[role="status"]');
  await expect(status).toHaveText('Thanks, we have it.');
  await expect(status).toBeFocused();
  await expect(page.locator('#f')).toHaveCount(0);
});

test('[F-R6] a file goes back to the input it was chosen in, not to the first of that name', async ({ page }) => {
  const two = '<input type="file" id="a" name="files[]" aria-label="First"><input type="file" id="b" name="files[]" aria-label="Second">';
  const back = html(`<form id="f" action="/__form/ok" method="post" enctype="multipart/form-data" data-submit="fetch"><p role="alert">Add a title.</p>${two}<button id="go">Send</button></form>`, '422');
  await loadForm(page, FORM(back, 'enctype="multipart/form-data"').replace('<button', `${two}<button`));
  await page.setInputFiles('#b', FILE);
  await mark(page);
  await page.click('#go');
  await arrived(page);
  const names = (id) => page.locator(id).evaluate((el) => [.../** @type {HTMLInputElement} */ (el).files ?? []].map((file) => file.name));
  expect([await names('#a'), await names('#b')]).toEqual([[], ['note.txt']]);
});

test('[F-R5] focus is not taken from where the user has gone: what arrived is announced instead', async ({ page }) => {
  await page.route('**/__form/late', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fulfill({ status: 422, contentType: 'text/html; charset=utf-8',
      body: '<form id="f" action="/__form/ok" method="post" data-submit="fetch"><section data-form-summary role="alert" tabindex="-1"><h2 data-summary-heading>Please fix 1 error:</h2><ul data-summary-list><li><a href="#t">Title: Enter a title.</a></li></ul></section><label for="t">Title</label><input id="t" name="t" aria-invalid="true"><button id="go">Send</button></form>' });
  });
  await loadForm(page, `${FORM('/__form/late')}<label for="else">Elsewhere</label><input id="else">`);
  await mark(page);
  await page.click('#go');
  await page.click('#else');
  await page.keyboard.type('still typing');
  await arrived(page);
  await expect(page.locator('#else')).toBeFocused();
  await page.keyboard.type(' here');
  await expect(page.locator('#else')).toHaveValue('still typing here');
  await expect(page.locator('[aria-live]', { hasText: 'Please fix 1 error' })).toHaveCount(1);
});

test('[F-R5] a form that comes back with nothing to point at: focus goes to its first control, not to the form itself', async ({ page }) => {
  await loadForm(page, FORM(html('<form id="f" action="/__form/ok" method="post" data-submit="fetch"><input type="hidden" name="h" value="1"><label for="t">Title</label><input id="t" name="t"><button id="go">Send</button></form>')));
  await mark(page);
  await page.click('#go');
  await arrived(page);
  await expect(page.locator('#t')).toBeFocused();
  await expect(page.locator('#f')).not.toHaveAttribute('tabindex', /.*/);
});

test('[F-S3] another form on a page that takes the form\'s place keeps its own draft: only the form itself is the server\'s answer', async ({ page }) => {
  const other = '<form id="other" action="/__form/ok" method="post" data-autosave="other-draft"><label for="x">Note</label><input id="x" name="x"><button>Save</button></form>';
  await loadForm(page, FORM(html(`<main><h1 id="h">Thanks</h1>${other}</main>`), 'data-autosave="first-draft"'), 'form[data-autosave-init]');
  await page.evaluate(() => localStorage.setItem('vb:autosave:other-draft', JSON.stringify({ data: { x: 'from an earlier visit' }, timestamp: Date.now() })));
  await page.click('#go');
  await expect(page.locator('#h')).toBeFocused();
  await expect(page.locator('#x')).toHaveValue('from an earlier visit');
});

test('[F-R1] a form that arrives posts where it would with script off: its address is read against the one that answered', async ({ page }) => {
  const sent = recordRequests(page);
  const back = (action) => `<form id="f"${action === null ? '' : ` action="${action}"`} method="post" data-submit="fetch"><p role="alert">Add a title.</p><input name="t" value="T"><button id="go">Send</button><button id="alt" formaction="other">Other</button></form>`;
  let hits = 0;
  await page.route('**/__form/deep/save', (route) => {
    hits += 1;
    // First the form with no action of its own, then one with a relative address.
    return route.fulfill({ status: 422, contentType: 'text/html; charset=utf-8', body: back(hits === 1 ? null : 'again') });
  });
  await page.route('**/__form/deep/again', (route) => route.fulfill({ status: 204 }));
  await page.route('**/__form/deep/other', (route) => route.fulfill({ status: 204 }));
  await loadForm(page, FORM('/__form/deep/save'));
  await mark(page);
  await page.click('#go');
  await arrived(page);
  // No action: with script off the page would now be the one that answered, and the form would post to it.
  await mark(page);
  await page.click('#go');
  await arrived(page);
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await page.click('#alt');
  await expect.poll(() => sent.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual(['/__form/deep/save', '/__form/deep/save', '/__form/deep/again', '/__form/deep/other']);
});
