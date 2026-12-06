import { test, expect } from 'playwright/test';
import { loadForm, recordRequests } from '../support/form-page.js';

/** A form-associated element that submits the entries its attribute lists. */
const X_ENTRIES = `<script type="module">
  customElements.define('x-entries', class extends HTMLElement {
    static formAssociated = true;
    constructor() { super(); this.internals = this.attachInternals(); }
    connectedCallback() {
      const values = (this.getAttribute('entries') ?? '').split(',').filter(Boolean);
      const data = new FormData();
      for (const value of values) data.append(this.getAttribute('name'), value);
      this.internals.setFormValue(values.length ? data : null);
    }
  });
</script>`;

const toJSON = (page, submitter = null) => page.evaluate(async (selector) => {
  const { formToJSON } = await import('/src/lib/form-request.js');
  const form = /** @type {HTMLFormElement} */ (document.getElementById('f'));
  const { value, failed } = formToJSON(form, selector ? form.querySelector(selector) : null);
  return { value: JSON.parse(JSON.stringify(value)), failed: failed.map((f) => `${f.control.getAttribute('name')}:${f.type}`) };
}, submitter);

const CASES = [
  ['[F-J1] text, textarea, hidden and date are strings',
    '<input name="t" value="x"><textarea name="ta">y</textarea><input type="hidden" name="h" value="z"><input type="date" name="d" value="2026-04-15">',
    { t: 'x', ta: 'y', h: 'z', d: '2026-04-15' }],
  ['[F-J2] number and range are numbers, null when empty',
    '<input type="number" name="qty" value="2"><input type="number" name="n"><input type="range" name="r" value="50">',
    { qty: 2, n: null, r: 50 }],
  ['[F-J3] one checkbox with no value is true or false',
    '<input type="checkbox" name="gift"><input type="checkbox" name="news" checked>',
    { gift: false, news: true }],
  ['[F-J4] one checkbox with a value is that value, or absent',
    '<input type="checkbox" name="terms" value="yes" checked><input type="checkbox" name="promo" value="yes">',
    { terms: 'yes' }],
  ['[F-J5] several checkboxes, or a name ending [], are an array',
    '<input type="checkbox" name="c" value="a"><input type="checkbox" name="c" value="b" checked><input type="checkbox" name="tags[]" value="x">',
    { c: ['b'], tags: [] }],
  ['[F-J6] a radio group is its value, or null',
    '<input type="radio" name="plan" value="a"><input type="radio" name="plan" value="b"><input type="radio" name="size" value="m" checked>',
    { plan: null, size: 'm' }],
  ['[F-J7] select is a string; select multiple is always an array',
    '<select name="s"><option>a<option selected>b</select><select name="m0" multiple><option>a</select><select name="m2" multiple><option selected>a<option>b<option selected>c</select>',
    { s: 'b', m0: [], m2: ['a', 'c'] }],
  ['[F-J8] a custom element gives its entries: none, one, several',
    `${X_ENTRIES}<x-entries name="none"></x-entries><x-entries name="one" entries="4"></x-entries><x-entries name="many" entries="js,css"></x-entries>`,
    { one: '4', many: ['js', 'css'] }],
  ['[F-J8 F-J9] a custom element states its type with data-value-type',
    `${X_ENTRIES}<x-entries name="rating" entries="4" data-value-type="integer"></x-entries><x-entries name="sizes" entries="1.5,2" data-value-type="number"></x-entries><x-entries name="unset" data-value-type="number"></x-entries>`,
    { rating: 4, sizes: [1.5, 2] }],
  ['[F-J8 F-J5] a custom element whose name ends [] is always an array',
    `${X_ENTRIES}<x-entries name="tags[]"></x-entries><x-entries name="langs[]" entries="js"></x-entries><x-entries name="order[items][]"></x-entries>`,
    { tags: [], langs: ['js'], order: { items: [] } }],
  ['[F-J8] a custom element with multiple is always an array, as select multiple is',
    `${X_ENTRIES}<x-entries name="none" multiple></x-entries><x-entries name="one" multiple entries="js"></x-entries><x-entries name="two" multiple entries="js,css"></x-entries>`,
    { none: [], one: ['js'], two: ['js', 'css'] }],
  ['[F-J5 F-J10] a disabled member does not change the shape of its group',
    '<input type="checkbox" name="size" value="s" disabled><input type="checkbox" name="size" value="m" checked><input type="checkbox" name="color" value="r" disabled><input type="checkbox" name="color" value="g"><input name="phone" value="1"><input name="phone" value="2" disabled>',
    { size: ['m'], color: [], phone: ['1'] }],
  ['[F-J3 F-J6] a name whose controls are all disabled gives no key',
    '<input type="checkbox" name="gift" disabled><input type="radio" name="plan" value="a" disabled><fieldset disabled><input type="checkbox" name="x" value="1"><input type="checkbox" name="x" value="2"></fieldset><select name="s" disabled><option>a</select><input name="t" value="T">',
    { t: 'T' }],
  ['[F-J11] a hidden input paired with a radio group: the checked value, else the hidden one',
    '<input type="hidden" name="plan" value=""><input type="radio" name="plan" value="a"><input type="radio" name="plan" value="b"><input type="hidden" name="size" value="none"><input type="radio" name="size" value="m" checked><input type="radio" name="size" value="l">',
    { plan: '', size: 'm' }],
  ['[F-J9] data-value-type is read without regard to case, or to spaces around it',
    '<input name="n" data-value-type=" Number " value="3.5"><input name="b" data-value-type="BOOLEAN" value="yes">',
    { n: 3.5, b: true }],
  ['[F-J9] data-value-type coerces',
    `<input name="n1" data-value-type="number" value="3.5"><input name="i" data-value-type="integer" value="7"><input name="b1" data-value-type="boolean" value="true"><input name="b2" data-value-type="boolean" value="no"><input name="j" data-value-type="json" value='{"a":1}'><input name="n0" data-value-type="number">`,
    { n1: 3.5, i: 7, b1: true, b2: false, j: { a: 1 }, n0: null }],
  ['[F-J10] several plain controls of one name are an array',
    '<input name="phone" value="1"><input name="phone" value="2">',
    { phone: ['1', '2'] }],
  ['[F-J11] a hidden input paired with a checkbox: unchecked',
    '<input type="hidden" name="agree" value="0"><input type="checkbox" name="agree" value="1">',
    { agree: '0' }],
  ['[F-J11] a hidden input paired with a checkbox: checked',
    '<input type="hidden" name="agree" value="0"><input type="checkbox" name="agree" value="1" checked>',
    { agree: '1' }],
  ['[F-N1 F-J2 F-J3] the design example',
    '<input name="customer[email]" type="email" value="a@example.com"><input name="items[0][sku]" value="A-100"><input name="items[0][qty]" type="number" value="2"><input name="gift" type="checkbox"><select name="tags[]" multiple><option>x</select>',
    { customer: { email: 'a@example.com' }, items: [{ sku: 'A-100', qty: 2 }], gift: false, tags: [] }],
  ['[F-J5] a name ending [] with values appends each of them',
    '<input type="checkbox" name="tags[]" value="a" checked><input type="checkbox" name="tags[]" value="b"><input type="checkbox" name="tags[]" value="c" checked><input name="alias[]" value="x">',
    { tags: ['a', 'c'], alias: ['x'] }],
  ['dirname entries are included, and a dot in a name is not a path',
    '<input name="c" dirname="c.dir" value="hi">',
    { c: 'hi', 'c.dir': 'ltr' }],
  ['a control named elements, id or action changes nothing',
    '<input name="elements" value="e"><input name="id" value="7"><input name="action" value="a">',
    { elements: 'e', id: '7', action: 'a' }],
  ['a disabled control, a button and an output decide nothing and add no key',
    '<input name="t" value="x"><input name="off" value="1" disabled><fieldset disabled><input type="checkbox" name="gone"></fieldset><button name="b" value="1">B</button><output name="o">3</output>',
    { t: 'x' }],
  ['a selected file is left out: JSON cannot carry it',
    '<input name="t" value="x"><input type="file" name="doc">',
    { t: 'x' }],
];

for (const [title, controls, expected] of CASES) {
  test(title, async ({ page }) => {
    await loadForm(page, `<form id="f">${controls}</form>`, '#f');
    expect((await toJSON(page)).value).toEqual(expected);
  });
}

test('[F-J12] a formdata listener changes what is sent, and a name with no control is a string', async ({ page }) => {
  await loadForm(page, '<form id="f"><input name="phone" value="(555) 123-4567"></form>', '#f');
  await page.evaluate(() => document.getElementById('f').addEventListener('formdata', (event) => {
    /** @type {FormDataEvent} */ (event).formData.set('phone', '5551234567');
    /** @type {FormDataEvent} */ (event).formData.append('added', '1');
  }));
  expect((await toJSON(page)).value).toEqual({ phone: '5551234567', added: '1' });
});

test('[F-J13] a number in a text field is read with the page locale', async ({ page }) => {
  await loadForm(page, `<form id="f"><input name="en" data-value-type="number" value="1,234.56">
    <span lang="de"><input name="de" data-value-type="number" value="1.234,56"></span></form>`, '#f');
  expect((await toJSON(page)).value).toEqual({ en: 1234.56, de: 1234.56 });
});

test('[F-J13] a value no person typed is read as it is written, whatever the page locale', async ({ page }) => {
  await loadForm(page, `${X_ENTRIES}<form id="f" lang="de">
    <input type="hidden" name="total" value="1234.56" data-value-type="number">
    <input type="number" name="qty" value="1.5" step="0.5" data-value-type="number">
    <select name="rate" data-value-type="number"><option selected>0.075</select>
    <x-entries name="stars" entries="4.5" data-value-type="number"></x-entries>
    <input name="shown" value="1.250" readonly data-value-type="number">
    <input name="typed" value="1.250" data-value-type="number"></form>`, '#f');
  // The same text twice: a field nobody can type in holds what code wrote,
  // and one a person types in is read as German writes it.
  expect((await toJSON(page)).value).toEqual({ total: 1234.56, qty: 1.5, rate: 0.075, stars: 4.5, shown: 1.25, typed: 1250 });
});

test('[F-J9] valueFits does not judge a control that sends nothing: one with no name', async ({ page }) => {
  await loadForm(page, '<form id="f"><input id="bare" data-value-type="integer" value="Large"><input id="named" name="n" data-value-type="integer" value="Large"></form>', '#f');
  expect(await page.evaluate(async () => {
    const { valueFits } = await import('/src/lib/form-request.js');
    return ['bare', 'named'].map((id) => valueFits(document.getElementById(id)));
  })).toEqual([true, false]);
});

test('[F-J8 F-J9] the components take the same two statements: a list for combo-box multiple, a number for star-rating and stepper-wc', async ({ page }) => {
  await loadForm(page, `<form id="f">
    <label for="cm">Tags</label><combo-box multiple><input id="cm" name="tags[]"><ul><li data-value="js">JavaScript</li><li data-value="css">CSS</li></ul></combo-box>
    <star-rating name="stars" label="Rating" data-value-type="integer"></star-rating>
    <stepper-wc name="size" aria-label="Size" data-min="0" data-max="100" value="12" data-value-type="number"></stepper-wc>
    <star-rating name="plain" label="Plain"></star-rating>
  </form>`, 'combo-box[data-upgraded]');
  await page.waitForSelector('stepper-wc[data-upgraded]', { state: 'attached' });
  await page.waitForSelector('star-rating[data-upgraded]', { state: 'attached' });
  expect((await toJSON(page)).value).toEqual({ tags: [], size: 12 });

  await page.locator('#cm').fill('Java');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.evaluate(() => {
    for (const rating of document.querySelectorAll('star-rating')) /** @type {any} */ (rating).value = 4;
  });
  expect((await toJSON(page)).value).toEqual({ tags: ['js'], stars: 4, size: 12, plain: '4' });
});

test('[F-J9] a value that cannot be coerced is reported and kept as text', async ({ page }) => {
  await loadForm(page, '<form id="f"><input name="n" data-value-type="number" value="abc"><input name="i" data-value-type="integer" value="1.5"></form>', '#f');
  expect(await toJSON(page)).toEqual({ value: { n: 'abc', i: '1.5' }, failed: ['n:number', 'i:integer'] });
});

test('[F-J9] an unknown data-value-type blames no control: the text is kept, and the authoring check reports it', async ({ page }) => {
  await loadForm(page, '<form id="f"><input name="n" data-value-type="float" value="1.5"></form>', '#f');
  expect(await toJSON(page)).toEqual({ value: { n: '1.5' }, failed: [] });
});

test('the submitter is included', async ({ page }) => {
  await loadForm(page, '<form id="f"><input name="t" value="x"><button id="b" name="intent" value="save">Save</button></form>', '#f');
  expect((await toJSON(page, '#b')).value).toEqual({ t: 'x', intent: 'save' });
});

test('the structure has no prototypes to reach: __proto__ is an ordinary key', async ({ page }) => {
  await loadForm(page, '<form id="f"><input name="__proto__[polluted]" value="yes"><input name="constructor" value="c"></form>', '#f');
  // Compared as text: a key named __proto__ does not survive the trip out of the page.
  const text = await page.evaluate(async () => {
    const { formToJSON } = await import('/src/lib/form-request.js');
    return JSON.stringify(formToJSON(/** @type {HTMLFormElement} */ (document.getElementById('f'))).value);
  });
  expect(text).toBe('{"__proto__":{"polluted":"yes"},"constructor":"c"}');
  expect(await page.evaluate(() => /** @type {any} */ ({}).polluted)).toBeUndefined();
});

// ── The request plan ─────────────────────────────────────────────────

const plan = (page, submitter = null) => page.evaluate(async (selector) => {
  const { planRequest } = await import('/src/lib/form-request.js');
  const form = /** @type {HTMLFormElement} */ (document.getElementById('f'));
  const made = planRequest(form, selector ? form.querySelector(selector) : null);
  if ('error' in made) return { error: made.error, on: made.on.id || made.on.getAttribute('name') };
  const url = new URL(made.url);
  const body = made.body instanceof FormData ? [...made.body].map(([k, v]) => [k, typeof v === 'string' ? v : `file:${v.name}`])
    : made.body === null ? null : String(made.body);
  const headerNames = Object.keys(made.headers).map((name) => name.toLowerCase()).sort().join(',');
  return { ...made, url: url.pathname + url.search, origin: url.origin, body, headerNames };
}, submitter);

const PLANS = [
  ['[F-M1 F-M6] a missing method is GET, with the fields in the query',
    '<form id="f" action="/x?old=1"><input name="q" value="hello"></form>', null,
    { method: 'GET', url: '/x?q=hello', body: null, enctype: '' }],
  ['[F-M1] formmethod wins over method',
    '<form id="f" action="/x" method="post"><input name="q" value="1"><button id="b" formmethod="get">Go</button></form>', '#b',
    { method: 'GET', url: '/x?q=1' }],
  ['[F-M2 F-M5 F-E1] a hidden _method on a POST: the real method, urlencoded, no _method',
    '<form id="f" action="/x" method="post"><input type="hidden" name="_method" value="PUT"><input name="title" value="T"></form>', null,
    { method: 'PUT', url: '/x', body: 'title=T', enctype: 'application/x-www-form-urlencoded' }],
  ['[F-M2] _method is not honoured on a GET',
    '<form id="f" action="/x" method="get"><input type="hidden" name="_method" value="delete"></form>', null,
    { method: 'GET', url: '/x?_method=delete' }],
  ['[F-M4 F-M6] the clicked button wins over a hidden field, and DELETE has no body',
    '<form id="f" action="/x" method="post"><input type="hidden" name="_method" value="put"><input name="id" value="7"><button id="b" name="_method" value="delete" formaction="/x/7">Delete</button></form>', '#b',
    { method: 'DELETE', url: '/x/7?id=7', body: null, warnings: [expect.stringContaining('_method')] }],
  ['[F-M2] a named button chooses the method, and the other buttons do not',
    '<form id="f" action="/x" method="post"><input name="t" value="T"><button id="a">Publish</button><button id="b" name="_method" value="patch">Save draft</button><button name="_method" value="delete">Delete</button></form>', '#b',
    { method: 'PATCH', url: '/x', body: 't=T', warnings: [] }],
  ['[F-M3] method="put" on the form is sent as PUT',
    '<form id="f" action="/x" method="put"><input name="t" value="T"></form>', null,
    { method: 'PUT', body: 't=T' }],
  ['[F-M6] method="delete" on the form: no body, the fields in the query',
    '<form id="f" action="/x?old=1" method="delete" enctype="application/json"><input name="t" value="T"></form>', null,
    { method: 'DELETE', url: '/x?t=T', body: null, enctype: '', headerNames: 'accept' }],
  ['[F-M7] no action: the page itself, whatever <base> says',
    '<base href="/elsewhere/"><form id="f" method="post"><input name="t" value="T"></form>', null,
    { url: expect.stringMatching(/^\/__form-page-/) }],
  ['[F-M7] an empty formaction is the page itself, and a relative action follows <base>',
    '<base href="/elsewhere/"><form id="f" method="post" action="save"><input name="t" value="T"><button id="b" formaction="">Go</button></form>', '#b',
    { url: expect.stringMatching(/^\/__form-page-/) }],
  ['[F-M7] a relative action follows <base>',
    '<base href="/elsewhere/"><form id="f" method="post" action="save"><input name="t" value="T"></form>', null,
    { url: '/elsewhere/save' }],
  ['[F-M7] controls named action, method, id and elements do not change the request',
    '<form id="f" action="/x" method="post"><input name="action" value="/evil"><input name="method" value="get"><input name="id" value="9"><input name="elements" value="e"></form>', null,
    { method: 'POST', url: '/x', body: 'action=%2Fevil&method=get&id=9&elements=e' }],
  ['[F-E2] enctype JSON gives a JSON body',
    '<form id="f" action="/x" method="post" enctype="application/json"><input name="a[b]" value="1"></form>', null,
    { enctype: 'application/json', body: '{"a":{"b":"1"}}', headers: expect.objectContaining({ 'content-type': 'application/json' }) }],
  ['[F-E2 F-M2 F-M5] a JSON PATCH: the method is not in the body',
    '<form id="f" action="/x" method="post" enctype="application/json"><input type="hidden" name="_method" value="patch"><input type="number" name="qty" value="2"></form>', null,
    { method: 'PATCH', enctype: 'application/json', body: '{"qty":2}' }],
  ['[F-E1] formenctype wins over enctype',
    '<form id="f" action="/x" method="post" enctype="application/json"><input name="a" value="1"><button id="b" formenctype="text/plain">Go</button></form>', '#b',
    { enctype: 'text/plain', body: 'a=1\r\n' }],
  ['[F-E1] multipart is sent as the form data set itself',
    '<form id="f" action="/x" method="post" enctype="multipart/form-data"><input name="a" value="1"></form>', null,
    { enctype: 'multipart/form-data', body: [['a', '1']], headerNames: 'accept', hasFiles: false }],
  ['[F-H1] a data-header value becomes a header and leaves the body',
    '<form id="f" action="/x" method="post"><input type="hidden" name="csrf_token" value="tok" data-header="X-CSRF-Token"><input name="t" value="T"></form>', null,
    { body: 't=T', headers: expect.objectContaining({ 'X-CSRF-Token': 'tok' }) }],
  ['[F-H1] only the promoted control leaves the body, not another of the same name',
    '<form id="f" action="/x" method="post"><input name="k" value="b"><input type="hidden" name="k" value="a" data-header="X-K"><input name="k" value="c"></form>', null,
    { body: 'k=b&k=c', headers: expect.objectContaining({ 'X-K': 'a' }) }],
  ['[F-H1] a control that submits nothing sends no header: an unchecked box, a disabled field',
    '<form id="f" action="/x" method="post"><input type="checkbox" name="beta" value="1" data-header="X-Beta"><input type="checkbox" value="1" data-header="X-Gamma"><input type="hidden" name="off" value="1" data-header="X-Off" disabled><input type="checkbox" value="yes" data-header="X-Delta" checked></form>', null,
    { body: '', headerNames: 'accept,content-type,x-delta', headers: expect.objectContaining({ 'X-Delta': 'yes' }) }],
  ['[F-H1] two controls for one header: both values, joined as HTTP joins them',
    '<form id="f" action="/x" method="post"><input type="hidden" name="a" value="1" data-header="X-Tag"><input type="hidden" name="b" value="2" data-header="x-tag"><input name="t" value="T"></form>', null,
    { body: 't=T', headerNames: 'accept,content-type,x-tag', headers: expect.objectContaining({ 'X-Tag': '1, 2' }) }],
  ['[F-H1] a header named like an object property is still only a header',
    '<form id="f" action="/x" method="post"><input type="hidden" name="p" value="v" data-header="__proto__"><input type="hidden" name="c" value="w" data-header="constructor"><input name="t" value="T"></form>', null,
    { body: 't=T', headerNames: '__proto__,accept,constructor,content-type' }],
  ['[F-H1] the pressed button can carry a header',
    '<form id="f" action="/x" method="post"><input name="t" value="T"><button id="a" name="intent" value="draft" data-header="X-Intent">Save draft</button><button id="b" name="intent" value="publish" data-header="X-Intent">Publish</button></form>', '#b',
    { body: 't=T', headerNames: 'accept,content-type,x-intent', headers: expect.objectContaining({ 'X-Intent': 'publish' }) }],
  ['[F-H1] a button that was not pressed carries nothing',
    '<form id="f" action="/x" method="post"><input name="t" value="T"><button id="a">Save</button><button id="b" name="intent" value="publish" data-header="X-Intent">Publish</button></form>', '#a',
    { body: 't=T', headerNames: 'accept,content-type' }],
  ['[F-H1] an unchecked box does not take the entry of a button with its name',
    '<form id="f" action="/x" method="post"><input type="checkbox" name="go" value="box" data-header="X-Go"><button id="b" name="go" value="button">Go</button></form>', '#b',
    { body: 'go=button', headerNames: 'accept,content-type' }],
  ['[F-H1] a JSON form: the promoted value is not in the JSON either',
    '<form id="f" action="/x" method="post" enctype="application/json"><input type="hidden" name="version" value="&quot;33a64df5&quot;" data-header="If-Match"><input name="t" value="T"></form>', null,
    { body: '{"t":"T"}', headers: expect.objectContaining({ 'If-Match': '"33a64df5"' }) }],
  ['[F-H1] a promoted box in a JSON form is a header and no key',
    '<form id="f" action="/x" method="post" enctype="application/json"><input type="checkbox" name="beta" data-header="X-Beta" checked><input name="t" value="T"></form>', null,
    { body: '{"t":"T"}', headers: expect.objectContaining({ 'X-Beta': 'on' }) }],
  ['[F-H2 F-A1] to another origin: no promoted header, no Prefer, the value stays in the body',
    '<form id="f" action="https://other.example/x" method="post" data-response="none"><input type="hidden" name="csrf_token" value="tok" data-header="X-CSRF-Token"></form>', null,
    { sameOrigin: false, body: 'csrf_token=tok', headerNames: 'accept,content-type', headers: { accept: 'application/json, application/problem+json' } }],
  ['[F-H4] a data-header control with no name is a header only',
    '<form id="f" action="/x" method="post"><input type="hidden" data-header="X-Requested-With" value="XMLHttpRequest"><input name="t" value="T"></form>', null,
    { body: 't=T', headers: expect.objectContaining({ 'X-Requested-With': 'XMLHttpRequest' }) }],
  ['[F-A1 F-A2] the default Accept, and nothing that names the library',
    '<form id="f" action="/x" method="post"><input name="t" value="T"></form>', null,
    { response: 'html', sameOrigin: true, headerNames: 'accept,content-type', headers: { accept: 'text/html, application/problem+json;q=0.9, application/json;q=0.8' } }],
  ['[F-A1] data-response="json" asks for JSON',
    '<form id="f" action="/x" method="post" data-response="JSON"><input name="t" value="T"></form>', null,
    { response: 'json', headerNames: 'accept,content-type', headers: { accept: 'application/json, application/problem+json' } }],
  ['[F-A1] data-response="none" asks for a minimal answer',
    '<form id="f" action="/x" method="post" data-response="none"><input name="t" value="T"></form>', null,
    { response: 'none', headerNames: 'accept,content-type,prefer', headers: { accept: 'application/json, application/problem+json', prefer: 'return=minimal' } }],
  ['[F-E1] the content type is the bare type, as the browser sends it',
    '<form id="f" action="/x" method="post"><input name="a" value="1"><button id="b" formenctype="text/plain">Go</button></form>', null,
    { headers: expect.objectContaining({ 'content-type': 'application/x-www-form-urlencoded' }) }],
  ['[F-E1] text/plain too',
    '<form id="f" action="/x" method="post"><input name="a" value="1"><button id="b" formenctype="text/plain">Go</button></form>', '#b',
    { headers: expect.objectContaining({ 'content-type': 'text/plain' }) }],
  ['[F-E4] a line break is CR LF in a form post, as the browser sends it',
    '<form id="f" action="/x" method="post"><textarea name="msg">one\ntwo</textarea><button id="b" formenctype="text/plain">Go</button><button id="g" formmethod="get">Get</button></form>', null,
    { body: 'msg=one%0D%0Atwo' }],
  ['[F-E4] in text/plain',
    '<form id="f" action="/x" method="post"><textarea name="msg">one\ntwo</textarea><button id="b" formenctype="text/plain">Go</button></form>', '#b',
    { body: 'msg=one\r\ntwo\r\n' }],
  ['[F-E4] and in a query',
    '<form id="f" action="/x" method="post"><textarea name="msg">one\ntwo</textarea><button id="g" formmethod="get">Get</button></form>', '#g',
    { url: '/x?msg=one%0D%0Atwo' }],
  ['[F-J1] in JSON a line break is the one the field holds',
    '<form id="f" action="/x" method="post" enctype="application/json"><textarea name="msg">one\ntwo</textarea></form>', null,
    { body: '{"msg":"one\\ntwo"}' }],
  ['[F-M1] an empty formmethod is GET, as in the browser',
    '<form id="f" action="/x" method="post"><input name="q" value="1"><button id="b" formmethod="">Go</button></form>', '#b',
    { method: 'GET', url: '/x?q=1' }],
  ['[F-E1] an empty formenctype is urlencoded, as in the browser',
    '<form id="f" action="/x" method="post" enctype="multipart/form-data"><input name="a" value="1"><button id="b" formenctype="">Go</button></form>', '#b',
    { enctype: 'application/x-www-form-urlencoded', body: 'a=1' }],
  ['[F-M1 F-E1] method and enctype are read without regard to case',
    '<form id="f" action="/x" method="POST" enctype="Application/JSON"><input name="a" value="1"></form>', null,
    { method: 'POST', enctype: 'application/json', body: '{"a":"1"}' }],
  ['[F-M5] a radio group that chooses the method leaves no key in a JSON body',
    '<form id="f" action="/x" method="post" enctype="application/json"><input type="radio" name="_method" value="put" checked><input type="radio" name="_method" value="patch"><input name="t" value="T"></form>', null,
    { method: 'PUT', body: '{"t":"T"}' }],
  ['[F-J9] a value that cannot be invalid and does not fit is sent as text, and the console is told',
    '<form id="f" action="/x" method="post" enctype="application/json"><input type="hidden" name="h" value="maybe" data-value-type="boolean"><input name="t" value="T"></form>', null,
    { body: '{"h":"maybe","t":"T"}', warnings: [expect.stringContaining('data-value-type')] }],
];

for (const [title, markup, submitter, expected] of PLANS) {
  test(title, async ({ page }) => {
    await loadForm(page, markup, '#f');
    expect(await plan(page, submitter)).toMatchObject(expected);
  });
}

const REFUSED = [
  ['[F-M3] an unknown _method', '<form id="f" action="/x" method="post"><input type="hidden" name="_method" value="trace"></form>', '_method'],
  ['[F-M3] an unknown method', '<form id="f" action="/x" method="query"></form>', 'f'],
  ['method="dialog" closes a dialog: there is no request to plan', '<form id="f" action="/x" method="dialog"></form>', 'f'],
  ['[F-M3] method=" POST ": with spaces around it, it is not a method the browser knows', '<form id="f" action="/x" method=" POST "></form>', 'f'],
  ['[F-H3] a header the browser would drop without saying so', '<form id="f" action="/x" method="post"><input type="hidden" name="h" value="1" data-header="Access-Control-Request-Private-Network"></form>', 'h'],
  ['[F-H3] a method override header that asks for TRACE', '<form id="f" action="/x" method="post"><input type="hidden" name="h" value="TRACE" data-header="X-HTTP-Method-Override"></form>', 'h'],
  ['[F-E2] an unknown enctype', '<form id="f" action="/x" method="post" enctype="text/xml"></form>', 'f'],
  ['[F-A1] an unknown data-response', '<form id="f" action="/x" method="post" data-response="xml"></form>', 'f'],
  ['[F-J9] an unknown data-value-type', '<form id="f" action="/x" method="post"><input name="d" data-value-type="date"></form>', 'd'],
  ['[F-H3] a header value that cannot be a header', '<form id="f" action="/x" method="post"><textarea name="h" data-header="X-Note">one\ntwo</textarea></form>', 'h'],
  ...['Cookie', 'Host', 'Sec-Fetch-Site', 'Proxy-Authorization', 'X Bad', '', 'Content-Type', 'Accept'].map((name) => [
    `[F-H3] data-header="${name}" is refused`,
    `<form id="f" action="/x" method="post"><input type="hidden" name="h" value="v" data-header="${name}"></form>`, 'h']),
];

for (const [title, markup, on] of REFUSED) {
  test(title, async ({ page }) => {
    await loadForm(page, markup, '#f');
    const made = await plan(page);
    expect(made.error).toEqual(expect.any(String));
    expect(made.error.length).toBeGreaterThan(10);
    expect(made.on).toBe(on);
  });
}

test('checkForm finds nothing wrong with method="dialog": the coordinator hands such a form to the browser', async ({ page }) => {
  await loadForm(page, '<dialog open><form id="f" method="dialog"><button id="ok">OK</button></form></dialog><form id="g" action="/x" method="post"><button id="c" formmethod="dialog">Cancel</button></form>', '#f');
  expect(await page.evaluate(async () => {
    const { checkForm, submitMethod } = await import('/src/lib/form-request.js');
    const f = /** @type {HTMLFormElement} */ (document.getElementById('f'));
    const g = /** @type {HTMLFormElement} */ (document.getElementById('g'));
    const c = document.getElementById('c');
    return [checkForm(f), submitMethod(f), checkForm(g, c), submitMethod(g, c), submitMethod(g)];
  })).toEqual([null, 'dialog', null, 'dialog', 'post']);
});

test('[F-H3] a method override header with a method a form may ask for is sent', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/x" method="post"><input type="hidden" name="h" value="PUT" data-header="X-HTTP-Method-Override"><input name="t" value="T"></form>', '#f');
  expect(await plan(page)).toMatchObject({ body: 't=T', headers: expect.objectContaining({ 'X-HTTP-Method-Override': 'PUT' }) });
});

test('[F-M2] the pressed button is in the request where the browser cannot put it there itself', async ({ page }) => {
  // Before FormData took the pressed button as a second argument (Safari
  // before 16.4), the button's entry was missing, and a "Delete" button
  // named _method would have gone out as a plain POST.
  await page.addInitScript(() => {
    const Native = window.FormData;
    window.FormData = /** @type {any} */ (class extends Native {
      /** @param {HTMLFormElement} [form] */
      constructor(form) { super(form); }
    });
  });
  await loadForm(page, '<form id="f" action="/x" method="post"><input name="id" value="7"><button id="save" name="intent" value="save">Save</button><button id="del" name="_method" value="delete">Delete</button></form>', '#f');
  expect(await plan(page, '#del')).toMatchObject({ method: 'DELETE', url: '/x?id=7', body: null });
  expect(await plan(page, '#save')).toMatchObject({ method: 'POST', body: 'id=7&intent=save' });
});

test('[F-M3] a clicked button with an unknown _method is refused, and so is an unknown formmethod or formenctype', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/x" method="post"><input name="t" value="T">
    <button id="ok">Save</button><button id="m" name="_method" value="trace">Trace</button>
    <button id="fm" formmethod="query">Query</button><button id="fe" formenctype="text/xml">XML</button></form>`, '#f');
  expect(await plan(page, '#ok')).toMatchObject({ method: 'POST', body: 't=T' });
  for (const id of ['m', 'fm', 'fe']) expect(await plan(page, `#${id}`)).toEqual({ error: expect.any(String), on: id });
});

test('[F-M3 F-J12] a _method a formdata listener set is checked too', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/x" method="post"><input name="t" value="T"></form>', '#f');
  await page.evaluate(() => { /** @type {any} */ (window).method = 'delete'; });
  await page.evaluate(() => document.getElementById('f').addEventListener('formdata', (event) => {
    /** @type {FormDataEvent} */ (event).formData.set('_method', /** @type {any} */ (window).method);
  }));
  expect(await plan(page)).toMatchObject({ method: 'DELETE', url: '/x?t=T', body: null });
  await page.evaluate(() => { /** @type {any} */ (window).method = 'connect'; });
  expect(await plan(page)).toEqual({ error: expect.any(String), on: 'f' });
});

test('[F-H1 F-J12] the header carries what the form data set holds, so a formdata listener can refresh a token', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/x" method="post"><input type="hidden" name="csrf_token" value="stale" data-header="X-CSRF-Token"><input name="t" value="T"></form>', '#f');
  await page.evaluate(() => document.getElementById('f').addEventListener('formdata', (event) => {
    /** @type {FormDataEvent} */ (event).formData.set('csrf_token', 'fresh');
  }));
  expect(await plan(page)).toMatchObject({ body: 't=T', headers: expect.objectContaining({ 'X-CSRF-Token': 'fresh' }) });
});

test('[F-E3 F-E4] a selected file: multipart for a JSON form, its name for a urlencoded one', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/x" method="post" enctype="application/json"><input name="t" value="T"><input type="file" id="doc" name="doc"></form>`, '#f');
  expect(await plan(page)).toMatchObject({ enctype: 'application/json', hasFiles: false, body: '{"t":"T"}', warnings: [] });
  await page.setInputFiles('#doc', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  expect(await plan(page)).toMatchObject({ enctype: 'multipart/form-data', hasFiles: true, body: [['t', 'T'], ['doc', 'file:note.txt']], headerNames: 'accept' });
  await page.evaluate(() => document.getElementById('f').removeAttribute('enctype'));
  expect(await plan(page)).toMatchObject({ enctype: 'application/x-www-form-urlencoded', body: 't=T&doc=note.txt', warnings: [expect.stringContaining('multipart/form-data')] });
  await page.evaluate(() => document.getElementById('f').setAttribute('method', 'get'));
  expect(await plan(page)).toMatchObject({ method: 'GET', url: '/x?t=T&doc=note.txt', body: null, hasFiles: true, warnings: [expect.stringContaining('multipart/form-data')] });
});

test('[F-E4] an empty file input is sent as the browser sends it, and is not a file', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/x" method="post"><input name="t" value="T"><input type="file" name="doc"></form>', '#f');
  expect(await plan(page)).toMatchObject({ body: 't=T&doc=', hasFiles: false, warnings: [] });
});

test('toRequest makes the Request the plan describes, with what the caller adds', async ({ page }) => {
  await loadForm(page, '<form id="f" action="/x?old=1" method="post" enctype="application/json"><input type="hidden" name="_method" value="put"><input type="hidden" name="v" value="7" data-header="If-Match"><input name="t" value="T"></form>', '#f');
  const made = await page.evaluate(async () => {
    const { planRequest, toRequest } = await import('/src/lib/form-request.js');
    const built = planRequest(/** @type {HTMLFormElement} */ (document.getElementById('f')));
    if ('error' in built) return built.error;
    const controller = new AbortController();
    const request = toRequest(built, { signal: controller.signal });
    const before = request.signal.aborted;
    controller.abort();
    return {
      isRequest: request instanceof Request, method: request.method, url: new URL(request.url).pathname + new URL(request.url).search,
      accept: request.headers.get('accept'), type: request.headers.get('content-type'), match: request.headers.get('if-match'),
      credentials: request.credentials, redirect: request.redirect, body: await request.clone().text(), aborts: [before, request.signal.aborted],
    };
  });
  expect(made).toEqual({
    isRequest: true, method: 'PUT', url: '/x?old=1',
    accept: 'text/html, application/problem+json;q=0.9, application/json;q=0.8', type: 'application/json', match: '7',
    credentials: 'same-origin', redirect: 'follow', body: '{"t":"T"}', aborts: [false, true],
  });
});

// ── data-value-type at the gate ──────────────────────────────────────

test('[F-J9] a value that cannot be coerced stops the submission, with a message at the field', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" enctype="application/json" data-validate data-submit="fetch">
    <form-field><label for="n">Quantity</label><input id="n" name="n" inputmode="numeric" data-value-type="integer" data-message-value-type="Enter a whole number." value="two">
      <output class="error" for="n"></output></form-field>
    <button id="go">Send</button><button id="skip" formnovalidate>Save draft</button></form>`);
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('form-field output.error')).toHaveText('Enter a whole number.');
  await expect(page.locator('form-field')).toHaveAttribute('data-invalid', '');
  await expect(page.locator('#n')).toHaveAttribute('aria-invalid', 'true');
  expect(sent).toHaveLength(0);

  await page.fill('#n', '2');
  await expect(page.locator('form-field')).not.toHaveAttribute('data-invalid', /.*/);
  await expect(page.locator('form-field output.error')).toHaveText('');
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toBe('{"n":2}');
});

test('[F-J9] with formnovalidate the text is sent as it is', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" enctype="application/json" data-validate data-submit="fetch">
    <input name="n" aria-label="Quantity" data-value-type="integer" value="two"><button id="skip" formnovalidate>Save draft</button></form>`);
  const sent = recordRequests(page);
  await page.click('#skip');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toBe('{"n":"two"}');
});

test('data-value-type is checked in a urlencoded form too', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <input name="n" aria-label="Quantity" data-value-type="number" value="abc"><button id="go">Send</button></form>`);
  const sent = recordRequests(page);
  await page.click('#go');
  await page.waitForTimeout(200);
  expect(sent).toHaveLength(0);
  expect(await page.locator('[name="n"]').evaluate((el) => /** @type {HTMLInputElement} */ (el).validationMessage)).toBe('Enter a valid value.');
  await expect(page.locator('[name="n"]')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('[name="n"]')).toBeFocused();

  // Typing a value that fits takes the message back at once.
  await page.fill('[name="n"]', '1,234.5');
  expect(await page.locator('[name="n"]').evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.valid)).toBe(true);
  await expect(page.locator('[name="n"]')).not.toHaveAttribute('aria-invalid', /.*/);
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toBe('n=1%2C234.5');
});

test('[F-J9 F-J13] the gate reads a number as the JSON will: by the locale for typed text, as code writes it elsewhere', async ({ page }) => {
  await loadForm(page, `<form id="f" lang="de" action="/__form/ok" method="post" enctype="application/json" data-validate data-submit="fetch" data-message-value-type="Bitte eine Zahl eingeben.">
    <input id="typed" name="typed" aria-label="Betrag" data-value-type="number" value="1000.000">
    <input type="hidden" name="total" value="1234.56" data-value-type="number">
    <button id="go">Senden</button></form>`);
  const sent = recordRequests(page);
  await page.click('#go');
  // "1000.000" could be a thousand or a million: refused, with the form's own message.
  expect(await page.locator('#typed').evaluate((el) => /** @type {HTMLInputElement} */ (el).validationMessage)).toBe('Bitte eine Zahl eingeben.');
  expect(sent).toHaveLength(0);
  // As German writes it, and then as a phone's keypad may write it.
  await page.fill('#typed', '1.250,5');
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toBe('{"typed":1250.5,"total":1234.56}');
  await page.fill('#typed', '0.500');
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].body).toBe('{"typed":0.5,"total":1234.56}');
});

test('[F-J9] the type check sets and takes back only its own message', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <input id="n" name="n" aria-label="Number" data-value-type="number" value="abc"><button id="go">Send</button></form>`);
  const message = () => page.locator('#n').evaluate((el) => /** @type {HTMLInputElement} */ (el).validationMessage);
  await page.click('#go');
  expect(await message()).toBe('Enter a valid value.');

  // Another check now speaks for the same control (a page's own, or a server's).
  await page.evaluate(() => /** @type {HTMLInputElement} */ (document.getElementById('n')).setCustomValidity('That number is taken.'));
  await page.fill('#n', 'xyz');
  expect(await message()).toBe('That number is taken.');
  await page.fill('#n', '5');
  expect(await message()).toBe('That number is taken.');

  // Once that check lets go, the type check is in charge again.
  await page.evaluate(() => /** @type {HTMLInputElement} */ (document.getElementById('n')).setCustomValidity(''));
  await page.fill('#n', 'xyz');
  expect(await message()).toBe('Enter a valid value.');
  await page.fill('#n', '6');
  expect(await message()).toBe('');
});

test('[F-J9] the summary lists a value that does not fit, beside what the other checks found', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <section data-form-summary role="alert" tabindex="-1" hidden><h2 data-summary-heading></h2><ul data-summary-list></ul></section>
    <form-field><label for="a">Amount</label><input id="a" name="a" data-value-type="number" value="abc"><output class="error" for="a"></output></form-field>
    <form-field><label for="b">Again</label><input id="b" name="b" data-value-type="number" data-match="a" value="5"><output class="error" for="b"></output></form-field>
    <button id="go">Send</button></form>`);
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('[data-summary-list] li')).toHaveText(['Amount: Enter a valid value.', 'Again: Values do not match']);
  await page.fill('#a', '5');
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
});

/** A form-associated element with a value and no validity of its own. */
const X_TEXT = `<script type="module">
  customElements.define('x-text', class extends HTMLElement {
    static formAssociated = true;
    constructor() { super(); this.internals = this.attachInternals(); this.tabIndex = 0; }
    get value() { return this.getAttribute('value') ?? ''; }
    set value(v) { this.quietly(v); this.dispatchEvent(new Event('input', { bubbles: true })); }
    /** Change the value as a script does, with no event. */
    quietly(v) { this.setAttribute('value', v); this.internals.setFormValue(v); }
    connectedCallback() { this.internals.setFormValue(this.value); }
  });
</script>`;

test('[F-J9] a custom element in a form-field: the field carries the message and the submission stops', async ({ page }) => {
  await loadForm(page, `${X_TEXT}<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <section data-form-summary role="alert" tabindex="-1" hidden><h2 data-summary-heading></h2><ul data-summary-list></ul></section>
    <form-field><label for="x">Amount</label><x-text id="x" name="amount" value="abc" data-value-type="number"></x-text><output class="error" for="x"></output></form-field>
    <button id="go">Send</button></form>`);
  await page.waitForSelector('form-field[data-upgraded]', { state: 'attached' });
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('form-field output.error')).toHaveText('Enter a valid value.');
  await expect(page.locator('[data-summary-list] li')).toHaveText(['Amount: Enter a valid value.']);
  await expect(page.locator('[data-form-summary]')).toBeFocused();
  await page.waitForTimeout(150);
  expect(sent).toHaveLength(0);

  await page.evaluate(() => { /** @type {any} */ (document.getElementById('x')).value = '5'; });
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toBe('amount=5');
});

test('[F-J9] a custom element put right by a script, with no event: the field\'s message goes when the form is sent', async ({ page }) => {
  await loadForm(page, `${X_TEXT}<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <form-field><label for="x">Amount</label><x-text id="x" name="amount" value="abc" data-value-type="number"></x-text><output class="error" for="x"></output></form-field>
    <button id="go">Send</button></form>`);
  await page.waitForSelector('form-field[data-upgraded]', { state: 'attached' });
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('form-field')).toHaveAttribute('data-invalid', '');
  await page.evaluate(() => /** @type {any} */ (document.getElementById('x')).quietly('5'));
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  await expect(page.locator('form-field')).not.toHaveAttribute('data-invalid', /.*/);
  await expect(page.locator('form-field output.error')).toHaveText('');
});

test('[F-J9] a custom element outside a form-field has nowhere to carry a message: its text is sent for the server to judge', async ({ page }) => {
  await loadForm(page, `${X_TEXT}<form id="f" action="/__form/ok" method="post" enctype="application/json" data-validate data-submit="fetch">
    <x-text name="amount" value="abc" data-value-type="number" aria-label="Amount"></x-text><button id="go">Send</button></form>`);
  const sent = recordRequests(page);
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toBe('{"amount":"abc"}');
});

test('[F-J9] an unchecked box and a field added later are judged by what they would send', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <input type="checkbox" name="extra" value="many" aria-label="Extra" data-value-type="number"><button id="go">Send</button></form>`);
  const sent = recordRequests(page);
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1); // unchecked: it sends nothing, so nothing is wrong

  await page.evaluate(() => {
    const input = Object.assign(document.createElement('input'), { name: 'late', value: 'abc' });
    input.setAttribute('data-value-type', 'number');
    input.setAttribute('aria-label', 'Late');
    document.getElementById('f').prepend(input);
  });
  await page.click('#go');
  await page.waitForTimeout(150);
  expect(sent).toHaveLength(1);
  // The field was added after the form was enhanced, and typing in it is still followed.
  await page.fill('[name="late"]', '7');
  expect(await page.locator('[name="late"]').evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.valid)).toBe(true);
});
