import { test, expect } from 'playwright/test';
import { loadForm, recordRequests } from '../support/form-page.js';

/**
 * A control's name becomes a property of its form, in front of the form's
 * own: <input name="elements"> makes form.elements that input. An edit form
 * with a field named "id" or "action" is ordinary, so the library reads a
 * form through its attributes and through the prototype's `elements`.
 */
const CLOBBERS = '<input type="hidden" name="elements" value="e"><input type="hidden" name="id" value="9"><input type="hidden" name="action" value="/evil"><input type="hidden" name="method" value="get"><input type="hidden" name="dataset" value="d">';

test('[F-M7] controls named elements, id, action, method and dataset: the form is still validated and sent to its own address', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">${CLOBBERS}
    <form-field><label for="n">Name</label><input id="n" name="n" required><output class="error" for="n"></output></form-field>
    <fieldset><legend>Plan</legend>
      <label><input type="radio" name="plan" value="a" required> A</label><label><input type="radio" name="plan" value="b"> B</label></fieldset>
    <button id="go" data-loading="Saving">Save</button></form>`);
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('form-field')).toHaveAttribute('data-invalid', '');
  await page.waitForTimeout(150);
  expect(sent).toHaveLength(0);
  expect(page.url()).toContain('__form-page-');

  await page.fill('#n', 'Ada');
  await page.check('input[value="b"]');
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
  expect(`${sent[0].method} ${sent[0].path}`).toBe('POST /__form/ok');
  expect(sent[0].body).toBe('elements=e&id=9&action=%2Fevil&method=get&dataset=d&n=Ada&plan=b');
  await expect(page.locator('#f[data-success]')).toHaveCount(1);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-busy', 'true');
});

test('a form the coordinator cannot enhance does not stop the others, now or later', async ({ page }) => {
  const errors = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  // A control named setAttribute takes the place of the method the coordinator needs first.
  await loadForm(page, `<form id="bad" action="/__form/ok" method="post" data-validate><input name="setAttribute" value="x" aria-label="Odd"><button>Go</button></form>
    <form id="good" action="/__form/ok" method="post" data-validate data-submit="fetch"><label for="r">R</label><input id="r" name="r" required><button id="go">Go</button></form>`, '#good[data-vb-enhanced]');
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('#r')).toHaveAttribute('aria-invalid', 'true');
  expect(sent).toHaveLength(0);

  await page.evaluate(() => document.querySelector('main').insertAdjacentHTML('beforeend',
    '<form id="late" data-validate action="/__form/ok" method="post"><input name="q" required aria-label="Q"><button>Go</button></form>'));
  await expect(page.locator('#late')).toHaveAttribute('data-vb-enhanced', '');
  expect(errors.filter((line) => /could not be enhanced/.test(line))).toHaveLength(1);
});

test('a control named elements: a draft is still saved and restored', async ({ page }) => {
  const form = `<form id="f" action="/__form/ok" method="post" data-autosave="clobber-draft"><input type="hidden" name="elements" value="e">
    <label for="note">Note</label><textarea id="note" name="note"></textarea><button>Send</button></form>`;
  await loadForm(page, form, 'form[data-autosave-init]');
  await page.fill('#note', 'kept');
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('clobber-draft')).length)).toBe(1);
  await loadForm(page, form, 'form[data-autosave-init]');
  await expect(page.locator('#note')).toHaveValue('kept');
});

test('a control named elements: a conditional section still follows its field', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate><input type="hidden" name="elements" value="e">
    <label for="kind">Kind</label><select id="kind" name="kind"><option value="a">A</option><option value="b">B</option></select>
    <fieldset id="biz" data-show-when="kind=b"><legend>Business</legend><label for="vat">VAT</label><input id="vat" name="vat"></fieldset>
    <button>Send</button></form>`);
  await expect(page.locator('#biz')).toBeHidden();
  await page.selectOption('#kind', 'b');
  await expect(page.locator('#biz')).toBeVisible();
});

test('a control named elements: a wizard still moves between its steps', async ({ page }) => {
  await loadForm(page, `<form id="w" data-wizard data-validate action="/__form/landed" method="get"><input type="hidden" name="elements" value="e">
    <fieldset data-wizard-step><legend>One</legend><label for="a">A</label><input id="a" name="a" required></fieldset>
    <fieldset data-wizard-step><legend>Two</legend><label for="b">B</label><input id="b" name="b"></fieldset></form>`, 'form[data-wizard-enhanced]');
  await page.fill('#a', 'x');
  await page.click('[data-wizard-next]');
  await expect(page.locator('#b')).toBeVisible();
  await expect(page.locator('#a')).toBeHidden();
});
