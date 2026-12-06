import { test, expect } from 'playwright/test';
import { loadForm, loadFormNoScript, serveSource, received, comparable } from '../support/form-page.js';

/**
 * Each case is sent twice: by the browser alone, and by fetch mode. The
 * server must understand the same thing both times (ground rule 3 of the
 * contract). `form(id)` returns the markup; `id` is unique to one test run.
 */
const echo = (id) => `/__form/contract/echo?case=${id}`;
const CASES = [
  { name: 'm-put', rules: 'F-M2 F-M5 F-Z1',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" data-submit="fetch"><input type="hidden" name="_method" value="put"><input name="title" value="T"><button id="go">Save</button></form>`,
    expect: { method: 'PUT', data: { title: 'T' } },
    // Fetch mode sends the real method; the browser alone sends a POST that asks for it.
    check: (got, mode) => expect(got.sent).toBe(mode === 'fetch' ? 'PUT' : 'POST') },
  { name: 'm-delete-button', rules: 'F-M4 F-M6 F-Z1',
    form: (id) => `<form id="f" action="/__form/error" method="post" data-submit="fetch"><input type="hidden" name="case" value="${id}"><input name="id" value="7"><button id="go" name="_method" value="delete" formaction="${echo(id)}">Delete</button></form>`,
    expect: { method: 'DELETE', data: { id: '7' } },
    check: (got, mode) => expect([got.sent, got.encoding]).toEqual(mode === 'fetch' ? ['DELETE', 'query'] : ['POST', 'urlencoded']) },
  { name: 'm-get', rules: 'F-M1 F-M6',
    form: (id) => `<form id="f" action="${echo(id)}" data-submit="fetch"><input type="hidden" name="case" value="${id}"><input name="q" value="hello"><button id="go">Search</button></form>`,
    expect: { method: 'GET', data: { q: 'hello' } } },
  { name: 'e-paths', rules: 'F-E1 F-N1',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" data-submit="fetch"><input name="customer[email]" value="a@example.com"><input name="items[0][sku]" value="A-100"><input type="checkbox" name="tags[]" value="a" checked><input type="checkbox" name="tags[]" value="b" checked><button id="go">Send</button></form>`,
    expect: { method: 'POST', data: { customer: { email: 'a@example.com' }, items: [{ sku: 'A-100' }], tags: ['a', 'b'] } },
    // The same encoding and the same bare content type, with and without script.
    check: (got) => expect([got.encoding, got.headers['content-type']]).toEqual(['urlencoded', 'application/x-www-form-urlencoded']) },
  { name: 'e-lines', rules: 'F-E4',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" data-submit="fetch"><textarea name="msg">one\ntwo</textarea><button id="go">Send</button></form>`,
    expect: { method: 'POST', data: { msg: 'one\r\ntwo' } } },
  { name: 'e-json', rules: 'F-E2 F-J2 F-J3',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" enctype="application/json" data-submit="fetch"><input name="items[0][qty]" type="number" value="2"><input name="gift" type="checkbox"><input name="note" value="hi"><button id="go">Send</button></form>`,
    expect: { method: 'POST', data: { items: [{ qty: 2 }], gift: false, note: 'hi' } },
    check: (got, mode) => {
      expect(got.encoding).toBe(mode === 'fetch' ? 'json' : 'urlencoded');
      // The same structure either way; only JSON can say a number and a false.
      expect(got.data).toEqual(mode === 'fetch' ? { items: [{ qty: 2 }], gift: false, note: 'hi' } : { items: [{ qty: '2' }], note: 'hi' });
    } },
  { name: 'e-multipart', rules: 'F-E1 F-Z1',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" enctype="multipart/form-data" data-submit="fetch"><input name="customer[email]" value="a@example.com"><input type="file" name="doc"><input type="file" name="none"><button id="go">Send</button></form>`,
    // One file chosen and one input left empty: the file arrives, the empty input adds nothing.
    before: (target) => target.setInputFiles('[name="doc"]', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') }),
    expect: { method: 'POST', data: { customer: { email: 'a@example.com' }, doc: { file: 'note.txt' } } },
    check: (got) => expect(got.encoding).toBe('multipart') },
  { name: 'h-token', rules: 'F-H1',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" data-submit="fetch"><input type="hidden" name="csrf_token" value="tok" data-header="X-CSRF-Token"><input name="t" value="T"><button id="go">Send</button></form>`,
    expect: { method: 'POST', data: { t: 'T' } }, ignore: ['csrf_token'],
    check: (got, mode) => {
      expect(got.headers['x-csrf-token'] ?? got.data.csrf_token).toBe('tok');
      expect('csrf_token' in got.data).toBe(mode !== 'fetch');
    } },
  { name: 'a-accept', rules: 'F-A1 F-A2',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" data-submit="fetch"><input name="t" value="T"><button id="go">Send</button></form>`,
    expect: { method: 'POST', data: { t: 'T' } },
    check: (got, mode) => {
      expect(got.headers['x-requested-with']).toBeUndefined();
      if (mode === 'fetch') expect(got.headers.accept).toBe('text/html, application/problem+json;q=0.9, application/json;q=0.8');
      else expect(got.headers['sec-fetch-mode']).toBe('navigate');
    } },
];

/**
 * A GET or DELETE puts the form's entries in place of the address's own
 * query, so those forms carry the case id as a hidden field. It, and a field
 * a case names in `ignore`, are left out of the comparison.
 */
const without = (data, keys) => Object.fromEntries(Object.entries(data).filter(([k]) => !keys.includes(k)));

for (const c of CASES) {
  for (const mode of ['script off', 'fetch']) {
    test(`[${c.rules}] ${c.name}: ${mode}`, async ({ page, browser }, testInfo) => {
      const id = `${c.name}-${mode === 'fetch' ? 'f' : 's'}-${testInfo.project.name}-${Date.now()}`;
      const off = mode === 'fetch' ? null : await loadFormNoScript(browser, c.form(id));
      const target = off ? off.page : page;
      if (!off) await loadForm(page, c.form(id));
      await c.before?.(target);
      await target.click('#go');
      await expect.poll(() => received(target, id)).not.toBeNull();
      const got = await received(target, id);
      expect(got.method).toBe(c.expect.method);
      expect(comparable(without(got.data, ['case', ...(c.ignore ?? [])]))).toEqual(comparable(c.expect.data));
      c.check?.(got, mode);
      await off?.context.close();
    });
  }
}

// ── The same end ─────────────────────────────────────────────────────
// What the user is left looking at is the same in both modes too: the page
// the server names, the server's messages, or the form again.

const OUTCOME_FORM = (action) => `<form id="f" action="${action}" method="post" data-validate data-submit="fetch">
  <form-field><label for="name">Name</label><input id="name" name="name"><output class="error" for="name"></output></form-field>
  <input name="customer[email]" aria-label="Email" value="not-an-address"><button id="go">Send</button></form>`;

for (const mode of ['script off', 'fetch']) {
  const open = async (browser, page, body) => {
    if (mode === 'fetch') {
      await loadForm(page, body);
      return { target: page, close: async () => {} };
    }
    const off = await loadFormNoScript(browser, body);
    return { target: off.page, close: () => off.context.close() };
  };

  test(`[F-Z3 F-O2] a valid post ends on the page the server names: ${mode}`, async ({ page, browser }, testInfo) => {
    const { target, close } = await open(browser, page, OUTCOME_FORM(`/__form/contract/echo?case=o-valid-${mode[0]}-${testInfo.project.name}-${Date.now()}`));
    await target.click('#go');
    await target.waitForURL('**/__form/landed');
    await close();
  });

  test(`[F-Z4 F-O5 F-X1] an invalid post shows the server's messages: ${mode}`, async ({ page, browser }, testInfo) => {
    const { target, close } = await open(browser, page, OUTCOME_FORM(`/__form/contract/invalid?case=o-invalid-${mode[0]}-${testInfo.project.name}-${Date.now()}`));
    await target.click('#go');
    await expect(target.getByText('Enter your name.')).toBeVisible();
    await expect(target.getByText('Enter an email address like name@example.com.')).toBeVisible();
    await close();
  });

  test(`[F-Z4 F-O3 F-R1] a server that re-renders the form: the same form, with its message and the typed value: ${mode}`, async ({ page, browser }) => {
    const context = mode === 'fetch' ? null : await browser.newContext({ javaScriptEnabled: false });
    const target = context ? await context.newPage() : page;
    await serveSource(target);
    await target.goto('/__form/contract/form');
    await target.fill('#profile [name="customer[email]"]', 'ada@example.com');
    await target.click('#go');
    await expect(target.locator('#profile output.error').first()).toHaveText('Enter your name.');
    await expect(target.locator('#profile [name="customer[email]"]')).toHaveValue('ada@example.com');
    // The summary the server rendered can be seen, in either mode. (The
    // border says that the stylesheet is in play: without it, an opacity
    // of 1 would say nothing.)
    await expect(target.locator('#profile [data-form-summary]')).toHaveCSS('border-top-width', '2px');
    await expect(target.locator('#profile [data-form-summary]')).toHaveCSS('opacity', '1');
    expect(await target.locator('#profile [data-form-summary]').evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(40);
    await context?.close();
  });
}
