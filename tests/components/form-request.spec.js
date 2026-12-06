import { test, expect } from 'playwright/test';
import { loadForm } from '../support/form-page.js';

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
    <input name="typed" value="1.234,5" data-value-type="number"></form>`, '#f');
  expect((await toJSON(page)).value).toEqual({ total: 1234.56, qty: 1.5, rate: 0.075, stars: 4.5, typed: 1234.5 });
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
