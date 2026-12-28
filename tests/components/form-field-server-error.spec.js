/**
 * A message the server rendered (V10, F-K1 of the form submission
 * contract): a <form-field data-invalid> with text in its error output
 * shows that text as the server's message for the value that was sent. It
 * goes when the user edits the field or submits again, it is never the
 * field's fallback message, and it never stops a submit.
 */

import { test, expect } from 'playwright/test';
import { loadForm, recordRequests } from '../support/form-page.js';

const RENDERED = `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
  <form-field data-invalid><label for="email">Email</label>
    <input id="email" name="email" type="email" value="taken@example.com" required aria-invalid="true" aria-describedby="email-error">
    <output id="email-error" class="error" for="email">That address is already registered.</output></form-field>
  <form-field><label for="name">Name</label><input id="name" name="name" required value="Ada">
    <output class="error" for="name">Enter your name.</output></form-field>
  <button id="go">Send</button></form>`;
const field = (page, id) => page.locator(`form-field:has(#${id})`);
const held = (page, id) => field(page, id).evaluate((el) => /** @type {any} */ (el).error);

test('[F-K1] a field the server rendered as invalid shows the server message and holds it', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  await expect(page.locator('#email-error')).toHaveText('That address is already registered.');
  await expect(field(page, 'email')).toHaveAttribute('data-invalid', '');
  await expect(page.locator('#email')).toHaveAttribute('aria-invalid', 'true');
  expect(await held(page, 'email')).toBe('That address is already registered.');
  await expect(page.locator('output[for="name"]')).toHaveText('');
});

test('[F-K1] it stays when the user only passes through, and goes when they edit', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  await page.focus('#email');
  await page.focus('#name');
  await expect(page.locator('#email-error')).toHaveText('That address is already registered.');
  // Use fill() with a valid email rather than pressSequentially('x'), which in
  // WebKit replaces selected input text with 'x' and triggers type="email" validation.
  await page.locator('#email').fill('other@example.com');
  await expect(page.locator('#email-error')).toHaveText('');
  await expect(field(page, 'email')).not.toHaveAttribute('data-invalid', /.*/);
});

test('[F-K1] it is not the fallback for a later, different error', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  await page.fill('#email', '');
  await page.focus('#name');
  await expect(field(page, 'email')).toHaveAttribute('data-invalid', '');
  await expect(page.locator('#email-error')).not.toHaveText('That address is already registered.');
  await expect(page.locator('#email-error')).not.toHaveText('');
});

test('[F-K1] it does not stop the next submit', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  const sent = recordRequests(page);
  await page.click('#go');
  await expect.poll(() => sent.length).toBe(1);
});

test('[F-K1] the next submit takes it back: it is not still there beside the new answer', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#email-error')).toHaveText('');
  await expect(field(page, 'email')).not.toHaveAttribute('data-invalid', /.*/);
  await expect(page.locator('#email')).not.toHaveAttribute('aria-invalid', /.*/);
  expect(await held(page, 'email')).toBe('');
});

test('[F-K1] the control is described by the message while it is held, and not after', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  await expect(page.locator('#email')).toHaveAttribute('aria-describedby', 'email-error');
  // The server's words are not a validity of the control: the browser has nothing to report.
  expect(await page.locator('#email').evaluate((el) => /** @type {HTMLInputElement} */ (el).validity.valid)).toBe(true);
  await page.locator('#email').fill('other@example.com');
  await expect(page.locator('#email')).not.toHaveAttribute('aria-invalid', /.*/);
  await expect(page.locator('#email')).not.toHaveAttribute('aria-describedby', /.*/);
});

test('[F-K1] in a form the browser validates, it does not stop the submit either', async ({ page }) => {
  // No data-validate and no data-submit: only <form-field> is at work here,
  // and the browser checks the form before it sends it.
  await loadForm(page, `<form id="f" action="/__form/landed" method="get">
    <form-field data-invalid><label for="email">Email</label>
      <input id="email" name="email" type="email" value="taken@example.com" required aria-invalid="true" aria-describedby="email-error">
      <output id="email-error" class="error" for="email">That address is already registered.</output></form-field>
    <button id="go">Send</button></form>`, 'form-field[data-upgraded]');
  expect(await held(page, 'email')).toBe('That address is already registered.');
  await page.click('#go');
  await page.waitForURL('**/__form/landed**');
});

test('[F-K1] it survives the field being moved, and is still not the fallback afterwards', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  await page.evaluate(() => {
    const form = document.getElementById('f');
    form.insertBefore(form.querySelector('form-field:has(#email)'), form.querySelector('#go'));
  });
  await expect(page.locator('#email-error')).toHaveText('That address is already registered.');
  expect(await held(page, 'email')).toBe('That address is already registered.');
  await page.fill('#email', '');
  await page.focus('#name');
  await expect(page.locator('#email-error')).not.toHaveText('That address is already registered.');
  await expect(page.locator('#email-error')).not.toHaveText('');
});

test('[F-K1] a saved draft that says what the page already says does not take the message away', async ({ page }) => {
  // The page loads again after a refusal (a redirect back, a form with no
  // id), with the old input and the error in it; the draft holds the same
  // input. Only the field the page left empty is given its draft back.
  await page.addInitScript(() => {
    localStorage.setItem('vb:autosave:load-draft', JSON.stringify({ data: { email: 'taken@example.com', name: 'Ada' }, timestamp: Date.now() }));
    document.addEventListener('autosave:restore', (event) => {
      /** @type {any} */ (window).restored = [.../** @type {any} */ (window).restored ?? [], /** @type {CustomEvent} */ (event).detail.fields];
    });
  });
  await loadForm(page, RENDERED.replace('data-validate', 'data-validate data-autosave="load-draft"').replace('value="Ada"', 'value=""'), 'form[data-autosave-init] form-field[data-upgraded]');
  await expect(page.locator('#name')).toHaveValue('Ada');
  await expect(page.locator('#email-error')).toHaveText('That address is already registered.');
  await expect(field(page, 'email')).toHaveAttribute('data-invalid', '');
  expect(await held(page, 'email')).toBe('That address is already registered.');
  expect(await page.evaluate(() => /** @type {any} */ (window).restored)).toEqual([['name']]);
});

test('[F-K1] a reset takes it back', async ({ page }) => {
  await loadForm(page, RENDERED.replace('<button id="go">', '<button type="reset" id="clear">Clear</button><button id="go">'), 'form-field[data-upgraded]');
  await page.click('#clear');
  await expect(page.locator('#email-error')).toHaveText('');
  await expect(field(page, 'email')).not.toHaveAttribute('data-invalid', /.*/);
  expect(await held(page, 'email')).toBe('');
});

test('error is the message setError() set, and empty for a field that holds none', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  expect(await held(page, 'name')).toBe('');
  await field(page, 'name').evaluate((el) => /** @type {any} */ (el).setError('Not that name.'));
  expect(await held(page, 'name')).toBe('Not that name.');
  await field(page, 'name').evaluate((el) => /** @type {any} */ (el).clearError());
  expect(await held(page, 'name')).toBe('');
});

test('a field marked invalid with no text holds nothing, and keeps its authored fallback rules', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <form-field data-invalid><label for="email">Email</label><input id="email" name="email" type="email" required>
      <output class="error" for="email"></output></form-field>
    <button id="go">Send</button></form>`, 'form-field[data-upgraded]');
  expect(await held(page, 'email')).toBe('');
  // Nothing is held, so leaving the field judges the value as usual.
  await page.fill('#email', 'a@example.com');
  await page.locator('#email').blur();
  await expect(field(page, 'email')).not.toHaveAttribute('data-invalid', /.*/);
});

test('[F-K1] a control that sets itself up when it joins the page has made no edit: the message stays (color-picker)', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" data-validate data-submit="fetch">
    <form-field data-invalid><label for="brand">Brand colour</label>
      <color-picker><input type="color" id="brand" name="brand" value="#336699" aria-invalid="true"></color-picker>
      <output id="brand-error" class="error" for="brand">That colour is taken by another team.</output></form-field>
    <button id="go">Send</button></form>`, 'form-field[data-upgraded] color-picker[data-upgraded]');
  await page.waitForTimeout(200);
  await expect(page.locator('#brand-error')).toHaveText('That colour is taken by another team.');
  await expect(field(page, 'brand')).toHaveAttribute('data-invalid', '');
  expect(await held(page, 'brand')).toBe('That colour is taken by another team.');
});
