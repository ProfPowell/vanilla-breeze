/**
 * Form attribute enhancers — data-switch, data-range, data-stepper,
 * data-color, data-mask (form-attr review F1 fixes).
 *
 * Covers: stepper honours disabled / readonly / fieldset and the step base,
 * custom button names; colour input is the single control with aria-hidden
 * decoration; range aria-valuetext, hidden decoration, max=0, Intl format;
 * mask literal digits, caret, incomplete validity, reset, unknown-type
 * retry, non-text types; switch role + registerInit wiring + s/l sizes;
 * every value-mirroring enhancer re-syncs after form.reset(); clones of an
 * enhanced control are re-wired, not skipped.
 *
 * Tests the working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { join } from 'node:path';

const REPO = join(import.meta.dirname, '..', '..');

const MODULES = ['switch-init', 'range-init', 'number-init', 'color-init', 'mask-init'];

/**
 * @param {import('playwright/test').Page} page
 * @param {string} body
 * @param {{ dir?: string, lang?: string }} [opts]
 */
async function load(page, body, { dir = 'ltr', lang = 'en' } = {}) {
  await page.route('**/src/**', (route) => route.fulfill({
    path: join(REPO, decodeURIComponent(new URL(route.request().url()).pathname)),
  }));
  const url = `/__form-attrs-g1-${Math.random().toString(36).slice(2)}.html`;
  const imports = MODULES.map((m) => `import '/src/utils/${m}.js';`).join('\n');
  await page.route(`**${url}`, (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8">
      <link rel="stylesheet" href="/src/main.css">
      <style>main { inline-size: 480px; }</style>
      <script type="module">${imports}
      window.__ready = true;</script>
      </head><body><main>${body}</main></body></html>`,
  }));
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => /** @type {any} */ (window).__ready);
}

/** Reset the form and wait past the deferred onFormReset callbacks. */
async function resetForm(page, id = 'f') {
  await page.evaluate((fid) => /** @type {HTMLFormElement} */ (document.getElementById(fid)).reset(), id);
  await page.waitForTimeout(50);
}

/* ------------------------------------------------------------------ */
/* data-stepper                                                        */
/* ------------------------------------------------------------------ */

test.describe('data-stepper', () => {
  const FORM = `<form id="f">
    <label for="n">Guests</label>
    <input type="number" id="n" min="2" max="10" value="2" data-stepper
      data-label-decrease="Fewer guests" data-label-increase="More guests">
    <label for="b">Base</label>
    <input type="number" id="b" min="1" step="5" value="2" data-stepper>
    <fieldset id="fs"><legend>Locked</legend>
      <label for="c">Count</label><input type="number" id="c" value="1" data-stepper>
    </fieldset>
  </form>`;

  test('buttons ignore clicks when the input is readonly or disabled', async ({ page }) => {
    await load(page, FORM);
    const inc = page.locator('#n + .number-inc');
    await page.locator('#n').evaluate((/** @type {HTMLInputElement} */ el) => { el.readOnly = true; });
    await page.waitForTimeout(20);
    expect(await inc.isDisabled()).toBe(true);
    await inc.click({ force: true });
    expect(await page.locator('#n').inputValue()).toBe('2');

    await page.locator('#n').evaluate((/** @type {HTMLInputElement} */ el) => { el.readOnly = false; el.disabled = true; });
    await page.waitForTimeout(20);
    expect(await inc.isDisabled()).toBe(true);
    await inc.click({ force: true });
    expect(await page.locator('#n').inputValue()).toBe('2');

    await page.locator('#n').evaluate((/** @type {HTMLInputElement} */ el) => { el.disabled = false; });
    await page.waitForTimeout(20);
    expect(await inc.isDisabled()).toBe(false);
    await inc.click();
    expect(await page.locator('#n').inputValue()).toBe('3');
  });

  test('a disabled fieldset locks the buttons and stepping', async ({ page }) => {
    await load(page, FORM);
    await page.evaluate(() => { /** @type {HTMLFieldSetElement} */ (document.getElementById('fs')).disabled = true; });
    const r = await page.evaluate(() => {
      const btn = /** @type {HTMLButtonElement} */ (document.querySelector('#c + .number-inc'));
      btn.click();
      return { value: /** @type {HTMLInputElement} */ (document.getElementById('c')).value, disabled: btn.matches(':disabled') };
    });
    expect(r).toEqual({ value: '1', disabled: true });
  });

  test('steps from the step base like stepUp()', async ({ page }) => {
    await load(page, FORM);
    await page.locator('#b + .number-inc').click();
    const r = await page.locator('#b').evaluate((/** @type {HTMLInputElement} */ el) => ({ v: el.value, valid: el.validity.valid }));
    expect(r).toEqual({ v: '6', valid: true });
  });

  test('custom button names from data-label-*; icons hidden', async ({ page }) => {
    await load(page, FORM);
    await expect(page.locator('#n ~ .number-inc')).toHaveAttribute('aria-label', 'More guests');
    await expect(page.locator('.number-wrapper:has(#n) .number-dec')).toHaveAttribute('aria-label', 'Fewer guests');
    await expect(page.locator('.number-wrapper:has(#b) .number-dec')).toHaveAttribute('aria-label', 'Decrease');
    await expect(page.locator('.number-wrapper:has(#n) .number-dec svg')).toHaveAttribute('aria-hidden', 'true');
  });

  test('button state re-syncs after form reset', async ({ page }) => {
    await load(page, FORM);
    const dec = page.locator('.number-wrapper:has(#n) .number-dec');
    expect(await dec.isDisabled()).toBe(true);
    await page.locator('#n + .number-inc').click();
    expect(await dec.isDisabled()).toBe(false);
    await resetForm(page);
    expect(await page.locator('#n').inputValue()).toBe('2');
    expect(await dec.isDisabled()).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* data-color                                                          */
/* ------------------------------------------------------------------ */

test.describe('data-color', () => {
  const FORM = `<form id="f">
    <label for="c">Brand colour</label>
    <input type="color" id="c" name="c" value="#6366f1" data-color>
    <button type="button" id="after">After</button>
  </form>`;

  test('the native input is the only control; display is aria-hidden', async ({ page }) => {
    await load(page, FORM);
    expect(await page.locator('.color-wrapper button').count()).toBe(0);
    await expect(page.locator('.color-display')).toHaveAttribute('aria-hidden', 'true');
    await page.locator('#c').focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('after');
    // The input stays labelled and on top of the display, so clicks reach it.
    const top = await page.evaluate(() => {
      const d = /** @type {HTMLElement} */ (document.querySelector('.color-display')).getBoundingClientRect();
      return document.elementFromPoint(d.left + d.width / 2, d.top + d.height / 2)?.id;
    });
    expect(top).toBe('c');
  });

  test('swatch and hex re-sync after reset and programmatic change', async ({ page }) => {
    await load(page, FORM);
    await page.locator('#c').evaluate((/** @type {HTMLInputElement} */ el) => {
      el.value = '#000000';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('.color-hex')).toHaveText('#000000');
    await resetForm(page);
    await expect(page.locator('.color-hex')).toHaveText('#6366f1');
    const bg = await page.locator('.color-swatch').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe('rgb(99, 102, 241)');
  });

  test('forced colours keep the swatch colour', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await load(page, FORM);
    const adjust = await page.locator('.color-swatch').evaluate((el) => getComputedStyle(el).forcedColorAdjust);
    expect(adjust).toBe('none');
  });

  test('a cloned enhanced input is re-wired, not skipped', async ({ page }) => {
    await load(page, FORM);
    await page.evaluate(() => {
      const wrapper = /** @type {Element} */ (document.querySelector('.color-wrapper'));
      const copy = /** @type {Element} */ (wrapper.cloneNode(true));
      /** @type {HTMLInputElement} */ (copy.querySelector('input')).id = 'c2';
      document.querySelector('main')?.append(copy);
    });
    await page.waitForTimeout(20);
    const r = await page.evaluate(() => {
      const input = /** @type {HTMLInputElement} */ (document.getElementById('c2'));
      input.value = '#ff0000';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const w = /** @type {Element} */ (input.parentElement);
      return { displays: w.querySelectorAll('.color-display').length, hex: w.querySelector('.color-hex')?.textContent };
    });
    expect(r).toEqual({ displays: 1, hex: '#ff0000' });
  });
});

/* ------------------------------------------------------------------ */
/* data-range                                                          */
/* ------------------------------------------------------------------ */

test.describe('data-range', () => {
  const PRICE = `<form id="f">
    <label for="r">Budget</label>
    <input type="range" id="r" min="0" max="2000" step="100" value="500" list="ticks"
      data-range data-bubble data-prefix="$" data-markers>
    <datalist id="ticks"><option value="0" label="Nothing"></option><option value="2000" label="All of it"></option></datalist>
  </form>`;

  test('aria-valuetext carries prefix, Intl format and datalist labels; decoration hidden', async ({ page }) => {
    await load(page, PRICE);
    const r = page.locator('#r');
    await expect(r).toHaveAttribute('aria-valuetext', '$500');
    await r.evaluate((/** @type {HTMLInputElement} */ el) => { el.value = '1500'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await expect(r).toHaveAttribute('aria-valuetext', '$1,500');
    await expect(page.locator('.range-bubble')).toHaveText('$1,500');
    await r.evaluate((/** @type {HTMLInputElement} */ el) => { el.value = '2000'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await expect(r).toHaveAttribute('aria-valuetext', 'All of it');
    for (const sel of ['.range-bubble', '.range-labels', '.range-markers']) {
      await expect(page.locator(sel)).toHaveAttribute('aria-hidden', 'true');
    }
  });

  test('locale from the closest [lang]', async ({ page }) => {
    await load(page, `<p lang="de"><label for="d">Menge</label>
      <input type="range" id="d" min="0" max="5000" value="1500" data-range data-bubble></p>`);
    await expect(page.locator('#d')).toHaveAttribute('aria-valuetext', '1.500');
    await expect(page.locator('.range-bubble')).toHaveText('1.500');
  });

  test('plain slider needs no aria-valuetext', async ({ page }) => {
    await load(page, `<label for="p">Volume</label><input type="range" id="p" value="40" data-range>`);
    expect(await page.locator('#p').getAttribute('aria-valuetext')).toBeNull();
  });

  test('max="0" is honoured (negative ranges)', async ({ page }) => {
    await load(page, `<label for="g">Gain</label><input type="range" id="g" min="-100" max="0" value="-25" data-range>`);
    const pct = await page.locator('.range-wrapper').evaluate((el) => /** @type {HTMLElement} */ (el).style.getPropertyValue('--range-pct'));
    expect(pct).toBe('75%');
  });

  test('markers are skipped above 100 steps', async ({ page }) => {
    await load(page, `<label for="m">Fine</label><input type="range" id="m" min="0" max="1000" value="5" data-range data-markers>`);
    expect(await page.locator('.range-markers').count()).toBe(0);
  });

  test('fill, bubble and valuetext re-sync after form reset', async ({ page }) => {
    await load(page, PRICE);
    await page.locator('#r').evaluate((/** @type {HTMLInputElement} */ el) => { el.value = '1800'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await resetForm(page);
    await expect(page.locator('.range-bubble')).toHaveText('$500');
    await expect(page.locator('#r')).toHaveAttribute('aria-valuetext', '$500');
    const pct = await page.locator('.range-wrapper').evaluate((el) => /** @type {HTMLElement} */ (el).style.getPropertyValue('--range-pct'));
    expect(pct).toBe('25%');
  });

  test('RTL: bubble and labels centre on the thumb', async ({ page }) => {
    await load(page, `<label for="t">Level</label>
      <input type="range" id="t" min="0" max="100" value="30" list="tl" data-range data-bubble data-suffix=" points">
      <datalist id="tl"><option value="0" label="Low"></option><option value="50" label="Mid"></option><option value="100" label="High"></option></datalist>`,
    { dir: 'rtl' });
    const g = await page.evaluate(() => {
      const input = /** @type {HTMLInputElement} */ (document.getElementById('t'));
      const ib = input.getBoundingClientRect();
      const thumb = parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.25;
      // RTL: value fraction measured from the right edge.
      const thumbAt = (/** @type {number} */ v) => ib.right - (thumb / 2 + (v / 100) * (ib.width - thumb));
      const centre = (/** @type {Element} */ el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
      return {
        bubble: [centre(/** @type {Element} */ (document.querySelector('.range-bubble'))), thumbAt(30)],
        labels: Array.from(document.querySelectorAll('.range-labels span'), (s, i) => [centre(s), thumbAt([0, 50, 100][i])]),
      };
    });
    expect(Math.abs(g.bubble[0] - g.bubble[1])).toBeLessThan(1);
    for (const [at, want] of g.labels) expect(Math.abs(at - want)).toBeLessThan(1);
  });
});

/* ------------------------------------------------------------------ */
/* data-mask                                                           */
/* ------------------------------------------------------------------ */

test.describe('data-mask', () => {
  test('literal digits in a custom pattern are not re-read as input', async ({ page }) => {
    await load(page, `<label for="m">Phone</label>
      <input type="text" id="m" data-mask="custom" data-pattern="+1 ###-####">`);
    await page.locator('#m').pressSequentially('5551234');
    expect(await page.locator('#m').inputValue()).toBe('+1 555-1234');
    expect(await page.locator('#m').getAttribute('data-raw-value')).toBe('5551234');
  });

  test('letters keep their case; * takes letters and digits only', async ({ page }) => {
    await load(page, `<label for="k">Key</label>
      <input type="text" id="k" data-mask="custom" data-pattern="AA-**">`);
    await page.locator('#k').pressSequentially('ab1!c');
    expect(await page.locator('#k').inputValue()).toBe('ab-1c');
  });

  test('caret stays put when an edit leaves nothing before it', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    await p.pressSequentially('5551234567');
    expect(await p.inputValue()).toBe('(555) 123-4567');
    await p.evaluate((/** @type {HTMLInputElement} */ el) => el.setSelectionRange(1, 1));
    await page.keyboard.press('Backspace');
    const r = await p.evaluate((/** @type {HTMLInputElement} */ el) => ({ v: el.value, at: el.selectionStart }));
    expect(r).toEqual({ v: '(555) 123-4567', at: 1 });
  });

  test('backspace over a literal deletes the character before it', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    await p.pressSequentially('5551234567');
    await p.evaluate((/** @type {HTMLInputElement} */ el) => el.setSelectionRange(10, 10)); // after "-"
    await page.keyboard.press('Backspace');
    expect(await p.inputValue()).toBe('(555) 124-567');
  });

  test('typing in the middle keeps the caret after the typed character', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    await p.pressSequentially('555123');
    await p.evaluate((/** @type {HTMLInputElement} */ el) => el.setSelectionRange(2, 2)); // after first 5
    await page.keyboard.type('9');
    const r = await p.evaluate((/** @type {HTMLInputElement} */ el) => ({ v: el.value, at: el.selectionStart }));
    expect(r).toEqual({ v: '(595) 512-3', at: 3 });
  });

  test('an incomplete value is invalid; complete or empty is valid', async ({ page }) => {
    await load(page, `<label for="s">SSN</label>
      <input type="text" id="s" data-mask="ssn" placeholder="123-45-6789">`);
    const s = page.locator('#s');
    await s.pressSequentially('12');
    let r = await s.evaluate((/** @type {HTMLInputElement} */ el) => ({ valid: el.checkValidity(), msg: el.validationMessage }));
    expect(r.valid).toBe(false);
    expect(r.msg).toContain('123-45-6789');
    await s.pressSequentially('3456789');
    expect(await s.evaluate((/** @type {HTMLInputElement} */ el) => el.checkValidity())).toBe(true);
    await s.fill('');
    expect(await s.evaluate((/** @type {HTMLInputElement} */ el) => el.checkValidity())).toBe(true);
  });

  test('form reset re-formats the default and refreshes data-raw-value', async ({ page }) => {
    await load(page, `<form id="f"><label for="p">Phone</label>
      <input type="tel" id="p" value="5551234567" data-mask="phone"></form>`);
    const p = page.locator('#p');
    expect(await p.inputValue()).toBe('(555) 123-4567');
    await p.fill('');
    await p.pressSequentially('999');
    await resetForm(page);
    expect(await p.inputValue()).toBe('(555) 123-4567');
    expect(await p.getAttribute('data-raw-value')).toBe('5551234567');
  });

  test('unknown preset is re-checked when the attribute is fixed', async ({ page }) => {
    await load(page, `<label for="u">Zip</label><input type="text" id="u" data-mask="zipp">`);
    expect(await page.locator('#u').getAttribute('data-mask-init')).toBeNull();
    await page.locator('#u').evaluate((el) => el.setAttribute('data-mask', 'zip'));
    await page.waitForTimeout(20);
    await page.locator('#u').pressSequentially('12a345');
    expect(await page.locator('#u').inputValue()).toBe('12345');
  });

  test('non-text types are left alone (no setSelectionRange errors)', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await load(page, `<label for="e">Email</label><input type="email" id="e" data-mask="custom" data-pattern="AAA">`);
    await page.locator('#e').pressSequentially('abc@d');
    expect(await page.locator('#e').inputValue()).toBe('abc@d');
    expect(await page.locator('#e').getAttribute('data-mask-init')).toBeNull();
    expect(errors).toEqual([]);
  });

  const check = (/** @type {HTMLInputElement} */ el) => el.checkValidity();

  test('a value with more digits than the mask holds is left as it is and invalid', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone" placeholder="(555) 123-4567">`);
    const p = page.locator('#p');
    await p.evaluate((/** @type {HTMLInputElement} */ el) => {
      el.value = '+1 555 123 4567';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(await p.inputValue()).toBe('+1 555 123 4567');
    expect(await p.getAttribute('data-raw-value')).toBe('15551234567');
    expect(await p.evaluate(check)).toBe(false);
    expect(await p.evaluate((/** @type {HTMLInputElement} */ el) => el.validationMessage)).toContain('(555) 123-4567');
  });

  test('typing an eleventh digit keeps every digit, and correcting it formats again (Review Focus 5)', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    expect(await p.getAttribute('maxlength')).toBeNull();
    await p.pressSequentially('15551234567');
    expect((await p.inputValue()).replace(/\D/g, '')).toBe('15551234567');
    expect(await p.evaluate(check)).toBe(false);
    await p.evaluate((/** @type {HTMLInputElement} */ el) => el.setSelectionRange(2, 2));
    await page.keyboard.press('Backspace');
    expect(await p.inputValue()).toBe('(555) 123-4567');
    expect(await p.getAttribute('data-raw-value')).toBe('5551234567');
    expect(await p.evaluate(check)).toBe(true);
  });

  test('deleting a space from a value that was left as entered removes only that space', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    await p.evaluate((/** @type {HTMLInputElement} */ el) => {
      el.value = '+1 555 123 4567';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.focus();
      el.setSelectionRange(3, 3); // after the space that follows "+1"
    });
    await page.keyboard.press('Backspace');
    expect(await p.inputValue()).toBe('+1555 123 4567');
    expect(await p.getAttribute('data-raw-value')).toBe('15551234567');
  });

  /** Set a whole value the way a paste, autofill or a script does. */
  const enter = (locator, value) => locator.evaluate((/** @type {HTMLInputElement} */ el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  const state = (locator) => locator.evaluate((/** @type {HTMLInputElement} */ el) => ({ value: el.value, valid: el.checkValidity() }));

  test('a whole value written another way is formatted when nothing would be lost', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">
      <label for="d">Date</label><input type="text" id="d" data-mask="date">
      <label for="c">Card</label><input type="text" id="c" data-mask="credit-card">`);
    for (const written of ['5551234567', '555.123.4567', '555-123-4567', '(555)123-4567', '555 123 4567', ' (555) 123-4567 ']) {
      await enter(page.locator('#p'), written);
      expect(await state(page.locator('#p')), written).toEqual({ value: '(555) 123-4567', valid: true });
    }
    await enter(page.locator('#d'), '01/05/2026');
    expect(await state(page.locator('#d'))).toEqual({ value: '01/05/2026', valid: true });
    await enter(page.locator('#c'), '4111-1111-1111-1111');
    expect(await state(page.locator('#c'))).toEqual({ value: '4111 1111 1111 1111', valid: true });
  });

  test('a whole value that would lose or regroup a character is left as entered and invalid', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">
      <label for="k">Key</label><input type="text" id="k" data-mask="custom" data-pattern="AA-####">
      <label for="d">Date</label><input type="text" id="d" data-mask="date">
      <label for="z">Zip</label><input type="text" id="z" data-mask="zip">`);
    for (const [id, written] of [
      ['p', '+45 12 34 56 78'], // a country code: not (451) 234-5678
      ['p', '45 12 34 56 78'],  // grouped in twos: the groups mean something
      ['k', 'ABC-1234'],        // a third letter the mask has no place for
      ['k', 'A1-2345'],         // a digit where a letter belongs
      ['d', '1/5/2026'],        // not 15/20/26
      ['d', '2026-01-15'],      // not 20/26/0115
      ['z', '12345-6789'],      // nine digits in a five-digit mask
    ]) {
      await enter(page.locator(`#${id}`), written);
      expect(await state(page.locator(`#${id}`)), written).toEqual({ value: written, valid: false });
    }
  });

  test('the card preset takes a number in any grouping: a card number is only its digits', async ({ page }) => {
    await load(page, `<label for="c">Card</label><input type="text" id="c" data-mask="credit-card">`);
    const c = page.locator('#c');
    await enter(c, '3782 822463 10005'); // American Express, as it is printed
    expect(await state(c)).toEqual({ value: '3782 8224 6310 005', valid: true });
    await enter(c, '4111-1111 11111111');
    expect(await state(c)).toEqual({ value: '4111 1111 1111 1111', valid: true });
    await enter(c, '4111 1111 1111 111a'); // a character with no place still does not fit
    expect(await state(c)).toEqual({ value: '4111 1111 1111 111a', valid: false });
    await enter(c, '4111 1111 1111 1111 1111'); // twenty digits: too long
    expect(await state(c)).toEqual({ value: '4111 1111 1111 1111 1111', valid: false });
  });

  test('an edit that was announced and never happened does not make a later whole value look typed', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    // Backspace in an empty field: the browser announces the edit and nothing changes.
    await p.evaluate((/** @type {HTMLInputElement} */ el) => {
      el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }));
    });
    await enter(p, '+45 12 34 56 78'); // then autofill writes the whole value
    expect(await state(p)).toEqual({ value: '+45 12 34 56 78', valid: false });
  });

  test('an authored value that does not fit is left alone, at load and after a reset', async ({ page }) => {
    await load(page, `<form id="f"><label for="p">Phone</label>
      <input type="tel" id="p" value="+1 555 123 4567" data-mask="phone"></form>`);
    const p = page.locator('#p');
    expect(await state(p)).toEqual({ value: '+1 555 123 4567', valid: false });
    await p.fill('');
    await p.pressSequentially('999');
    await resetForm(page);
    expect(await state(p)).toEqual({ value: '+1 555 123 4567', valid: false });
  });

  test('a value that was left as entered stays as entered while it is edited, until it fits', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    await enter(p, '+45 12 34 56 78');
    await p.focus();
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    expect(await state(p)).toEqual({ value: '+45 12 34 56 7', valid: false });
  });

  test('correcting a value that was left as entered keeps the caret where the user is working', async ({ page }) => {
    await load(page, `<label for="d">Date</label><input type="text" id="d" data-mask="date">
      <label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const caret = (locator) => locator.evaluate((/** @type {HTMLInputElement} */ el) => el.selectionStart);

    // 1/5/2026 does not fit. The user adds the two zeros where they belong.
    const d = page.locator('#d');
    await enter(d, '1/5/2026');
    await d.focus();
    await d.evaluate((/** @type {HTMLInputElement} */ el) => el.setSelectionRange(0, 0));
    await page.keyboard.type('0');
    expect(await state(d)).toEqual({ value: '01/5/2026', valid: false });
    await d.evaluate((/** @type {HTMLInputElement} */ el) => el.setSelectionRange(3, 3));
    await page.keyboard.type('0');
    expect(await state(d)).toEqual({ value: '01/05/2026', valid: true });
    expect(await caret(d)).toBe(4); // after the zero just typed, not at the end

    // A country code is deleted from the front of a telephone number.
    const p = page.locator('#p');
    await enter(p, '+1 555 123 4567');
    await p.focus();
    await p.evaluate((/** @type {HTMLInputElement} */ el) => el.setSelectionRange(3, 3));
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    expect(await state(p)).toEqual({ value: '(555) 123-4567', valid: true });
    expect(await caret(p)).toBe(1); // before the first digit
  });

  test('after a value was left as entered, replacing it by typing starts clean', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    await enter(p, '+45 12 34 56 78');
    await p.focus();
    await p.evaluate((/** @type {HTMLInputElement} */ el) => el.select());
    await page.keyboard.type('555');
    expect(await state(p)).toEqual({ value: '(555', valid: false });
    await page.keyboard.type('1234567');
    expect(await state(p)).toEqual({ value: '(555) 123-4567', valid: true });
  });

  test('a paste into the middle of a formatted value is still reformatted', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    await p.pressSequentially('55512');
    expect(await p.inputValue()).toBe('(555) 12');
    await p.evaluate((/** @type {HTMLInputElement} */ el) => {
      el.setSelectionRange(2, 2); // after the first 5
      el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertFromPaste', data: '9', bubbles: true, cancelable: true }));
      el.setRangeText('9', 2, 2, 'end');
      el.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', data: '9', bubbles: true }));
    });
    expect(await state(p)).toEqual({ value: '(595) 512', valid: false });
  });

  test('credit-card takes 15, 16 and 19 digits without changing them', async ({ page }) => {
    for (const [digits, shown] of [
      ['378282246310005', '3782 8224 6310 005'],
      ['4111111111111111', '4111 1111 1111 1111'],
      ['6212345678901234567', '6212 3456 7890 1234 567'],
    ]) {
      await load(page, `<label for="c">Card</label><input type="text" id="c" data-mask="credit-card">`);
      const c = page.locator('#c');
      await c.pressSequentially(digits);
      expect(await c.inputValue()).toBe(shown);
      expect(await c.evaluate(check)).toBe(true);
    }
  });

  test('a 14-digit card number is incomplete', async ({ page }) => {
    await load(page, `<label for="c">Card</label><input type="text" id="c" data-mask="credit-card">`);
    await page.locator('#c').pressSequentially('41111111111111');
    expect(await page.locator('#c').evaluate(check)).toBe(false);
  });

  test('an authored maxlength is kept', async ({ page }) => {
    await load(page, `<label for="z">Zip</label><input type="text" id="z" data-mask="zip" maxlength="5">`);
    expect(await page.locator('#z').getAttribute('maxlength')).toBe('5');
  });
});

/* ------------------------------------------------------------------ */
/* data-switch                                                         */
/* ------------------------------------------------------------------ */

test.describe('data-switch', () => {
  test('role=switch on initial and added switches; authored role kept', async ({ page }) => {
    await load(page, `<label><input type="checkbox" data-switch id="a"> A</label>
      <label><input type="checkbox" data-switch role="checkbox" id="b"> B</label>`);
    await expect(page.locator('#a')).toHaveAttribute('role', 'switch');
    await expect(page.locator('#b')).toHaveAttribute('role', 'checkbox');
    await page.evaluate(() => {
      const label = document.createElement('label');
      label.innerHTML = '<input type="checkbox" data-switch id="c"> C';
      document.querySelector('main')?.append(label);
    });
    await expect(page.locator('#c')).toHaveAttribute('role', 'switch');
  });

  test('s and l sizes', async ({ page }) => {
    await load(page, `<input type="checkbox" data-switch="s" id="s" aria-label="s">
      <input type="checkbox" data-switch id="m" aria-label="m">
      <input type="checkbox" data-switch="l" id="l" aria-label="l">`);
    const w = await page.evaluate(() => ['s', 'm', 'l'].map((id) =>
      /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect().width));
    expect(w[0]).toBeLessThan(w[1]);
    expect(w[1]).toBeLessThan(w[2]);
  });
});
