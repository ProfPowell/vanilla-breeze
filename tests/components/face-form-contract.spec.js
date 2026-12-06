/**
 * What the ten form-associated components submit (Form Next, defect V11).
 *
 * One rule: a component submits what its native counterpart submits. A
 * text-like one always sends one entry, an empty value when nothing is
 * entered, as an empty <input> does. A choice-like one sends nothing until
 * something is chosen, as an unchecked box or radio group does.
 *
 * Tests the working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { loadForm, serveSource } from '../support/form-page.js';

/** `initial` is what new FormData(form).getAll('v') holds before the user does anything. */
const CONTROLS = [
  { id: 'chat-input', tag: 'chat-input', initial: [''], markup: '<chat-input name="v"><textarea aria-label="Message"></textarea></chat-input>' },
  { id: 'comment-box', tag: 'comment-box', initial: [''], markup: '<comment-box name="v" label="Comment"></comment-box>' },
  { id: 'date-picker', tag: 'date-picker', initial: [''], markup: '<label for="d">Date</label><date-picker><input type="date" id="d" name="v"></date-picker>' },
  { id: 'time-picker', tag: 'time-picker', initial: [''], markup: '<label for="t">Time</label><time-picker><input type="time" id="t" name="v"></time-picker>' },
  { id: 'stepper-wc', tag: 'stepper-wc', initial: ['12'], markup: '<stepper-wc name="v" aria-label="Size" data-min="0" data-max="100" data-suffix="px" value="12"></stepper-wc>' },
  { id: 'color-picker', tag: 'color-picker', initial: ['#6366f1'], markup: '<label for="c">Colour</label><color-picker><input type="color" id="c" name="v" value="#6366f1"></color-picker>' },
  { id: 'combo-box', tag: 'combo-box', initial: [''], markup: '<label for="cb">Country</label><combo-box><input id="cb" name="v"><ul><li data-value="us">United States</li><li data-value="ca">Canada</li></ul></combo-box>' },
  { id: 'combo-box-multiple', tag: 'combo-box', initial: [], markup: '<label for="cm">Tags</label><combo-box multiple><input id="cm" name="v"><ul><li data-value="js">JavaScript</li><li data-value="css">CSS</li></ul></combo-box>' },
  { id: 'star-rating', tag: 'star-rating', initial: [], markup: '<star-rating name="v" label="Rating"></star-rating>' },
  { id: 'slide-accept', tag: 'slide-accept', initial: [], markup: '<slide-accept name="v">Slide to confirm</slide-accept>' },
  { id: 'calendar-wc', tag: 'calendar-wc', initial: [''], markup: '<calendar-wc name="v" data-selection="single"></calendar-wc>' },
];

const entries = (page, form = 'f') =>
  page.evaluate((id) => new FormData(/** @type {HTMLFormElement} */ (document.getElementById(id))).getAll('v'), form);

for (const control of CONTROLS) {
  test(`${control.id} submits ${JSON.stringify(control.initial)} before it is touched`, async ({ page }) => {
    await loadForm(page, `<form id="f">${control.markup}</form>`, `${control.tag}[data-upgraded]`);
    expect(await entries(page)).toEqual(control.initial);
  });
}

// ── Reset and restore ────────────────────────────────────────────────

/** A value to set through each component's `value` property. */
const SET = {
  'chat-input': 'Hello', 'comment-box': 'Hello', 'date-picker': '2026-04-15', 'time-picker': '09:30',
  'stepper-wc': '20', 'color-picker': '#ff0000', 'combo-box': 'ca', 'star-rating': 4, 'calendar-wc': '2026-04-15',
};

/** Remember the state each element hands to setFormValue (the value, when no state is given). */
const RECORD_STATE = () => {
  const owner = new WeakMap();
  const saved = new WeakMap();
  const attach = HTMLElement.prototype.attachInternals;
  HTMLElement.prototype.attachInternals = function () {
    const internals = attach.call(this);
    owner.set(internals, this);
    return internals;
  };
  const set = ElementInternals.prototype.setFormValue;
  ElementInternals.prototype.setFormValue = function (value, state) {
    saved.set(owner.get(this), state === undefined ? value : state);
    return set.call(this, value, state);
  };
  /** @type {any} */ (window).savedState = (el) => saved.get(el);
};

for (const control of CONTROLS.filter((c) => c.id in SET)) {
  test(`${control.id}: a reset returns to the initial value`, async ({ page }) => {
    await loadForm(page, `<form id="f">${control.markup}</form>`, `${control.tag}[data-upgraded]`);
    await page.evaluate(([tag, value]) => { /** @type {any} */ (document.querySelector(tag)).value = value; }, [control.tag, SET[control.id]]);
    expect(await entries(page)).toEqual([String(SET[control.id])]);
    await page.evaluate(() => /** @type {HTMLFormElement} */ (document.getElementById('f')).reset());
    expect(await entries(page)).toEqual(control.initial);
  });

  test(`${control.id}: a second copy restored from the saved state submits the same value`, async ({ page }) => {
    await page.addInitScript(RECORD_STATE);
    const second = control.markup.replaceAll('id="', 'id="b-').replaceAll('for="', 'for="b-');
    await loadForm(page, `<form id="f">${control.markup}</form><form id="g">${second}</form>`, `#g ${control.tag}[data-upgraded]`);
    await page.evaluate(([tag, value]) => {
      const [first, copy] = /** @type {any[]} */ ([...document.querySelectorAll(tag)]);
      first.value = value;
      copy.formStateRestoreCallback(/** @type {any} */ (window).savedState(first), 'restore');
    }, [control.tag, SET[control.id]]);
    expect(await entries(page, 'g')).toEqual(await entries(page, 'f'));
    expect(await entries(page, 'g')).toEqual([String(SET[control.id])]);
  });
}

test('combo-box multiple: a second copy restored from the saved state has the same tags', async ({ page }) => {
  await page.addInitScript(RECORD_STATE);
  const markup = CONTROLS.find((c) => c.id === 'combo-box-multiple').markup;
  await loadForm(page, `<form id="f">${markup}</form><form id="g">${markup.replaceAll('"cm"', '"b-cm"')}</form>`, '#g combo-box[data-upgraded]');
  await page.locator('#cm').fill('Java');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.evaluate(() => {
    const [first, copy] = /** @type {any[]} */ ([...document.querySelectorAll('combo-box')]);
    copy.formStateRestoreCallback(/** @type {any} */ (window).savedState(first), 'restore');
  });
  expect(await entries(page, 'g')).toEqual(['js']);
  await expect(page.locator('#g combo-box .tag')).toHaveText(/JavaScript/);
});

test('combo-box multiple: a restore is not the user\'s doing, so no change event fires', async ({ page }) => {
  await page.addInitScript(RECORD_STATE);
  // `custom` allows typed entries, so one that has no option is restored too.
  const markup = CONTROLS.find((c) => c.id === 'combo-box-multiple').markup.replace('<combo-box multiple>', '<combo-box multiple custom>');
  await loadForm(page, `<form id="f">${markup}</form>`, 'combo-box[data-upgraded]');
  const fired = await page.evaluate(() => {
    let changes = 0;
    document.addEventListener('combo-box:change', () => { changes += 1; });
    const data = new FormData();
    data.append('v', 'css');
    data.append('v', 'typed by hand');
    /** @type {any} */ (document.querySelector('combo-box')).formStateRestoreCallback(data, 'restore');
    return changes;
  });
  expect(fired).toBe(0);
  expect(await entries(page)).toEqual(['css', 'typed by hand']);
  await expect(page.locator('combo-box .tag')).toHaveText([/CSS/, /typed by hand/]);
});

// ── calendar-wc: the value property can be set ───────────────────────

test.describe('calendar-wc value', () => {
  const calendar = (mode) => `<form id="f"><calendar-wc name="v" data-selection="${mode}" data-month="4" data-year="2026"></calendar-wc></form>`;
  /** Set the value and read back what the calendar now holds. */
  const set = (page, value) => page.evaluate((v) => {
    const el = /** @type {any} */ (document.querySelector('calendar-wc'));
    el.value = v;
    return el.value;
  }, value);

  test('a range in either order, and a start alone', async ({ page }) => {
    await loadForm(page, calendar('range'), 'calendar-wc[data-upgraded]');
    expect(await set(page, '2026-04-20/2026-04-10')).toBe('2026-04-10/2026-04-20');
    expect(await entries(page)).toEqual(['2026-04-10/2026-04-20']);
    expect(await set(page, '2026-04-12')).toBe('2026-04-12');
  });

  test('several dates in multi mode, and clearing', async ({ page }) => {
    await loadForm(page, calendar('multi'), 'calendar-wc[data-upgraded]');
    expect(await set(page, '2026-04-20 2026-04-10')).toBe('2026-04-10 2026-04-20');
    expect(await set(page, '')).toBeNull();
    expect(await entries(page)).toEqual(['']);
  });

  test('a value that is not a date is ignored', async ({ page }) => {
    await loadForm(page, calendar('single'), 'calendar-wc[data-upgraded]');
    await set(page, '2026-04-15');
    for (const bad of ['tomorrow', '2026-02-30', '2026-4-5', '2026-04-15/2026-04-16']) {
      expect(await set(page, bad)).toBe('2026-04-15');
    }
  });

  test('the view moves to the selected date, so a restored selection is in sight', async ({ page }) => {
    await loadForm(page, calendar('single'), 'calendar-wc[data-upgraded]');
    await set(page, '2026-09-21');
    await expect(page.locator('calendar-wc td[data-selected] button[data-date="2026-09-21"]')).toBeVisible();
  });

  test('a calendar that cannot select submits nothing and takes no value', async ({ page }) => {
    await loadForm(page, '<form id="f"><calendar-wc name="v"></calendar-wc></form>', 'calendar-wc[data-upgraded]');
    expect(await set(page, '2026-04-15')).toBeNull();
    expect(await entries(page)).toEqual([]);
  });

  test('a date the grid would not let the user pick is ignored, by the setter and by a restore', async ({ page }) => {
    await loadForm(page, `<form id="f"><calendar-wc name="v" data-selection="single" data-month="4" data-year="2026"
      data-min-date="2026-04-05" data-max-date="2026-04-25" data-disabled-dates="2026-04-10"></calendar-wc></form>`, 'calendar-wc[data-upgraded]');
    await set(page, '2026-04-15');
    for (const bad of ['2026-04-10', '2026-04-01', '2026-06-01']) {
      expect(await set(page, bad)).toBe('2026-04-15');
    }
    await page.evaluate(() => {
      const el = /** @type {any} */ (document.querySelector('calendar-wc'));
      el.isDateDisallowed = (/** @type {Date} */ date) => date.getDate() === 20;
      el.value = '2026-04-20';
      el.formStateRestoreCallback('2026-06-01', 'restore');
    });
    expect(await entries(page)).toEqual(['2026-04-15']);
    // The view did not go to a month with no day to pick.
    await expect(page.locator('calendar-wc td[data-selected] button[data-date="2026-04-15"]')).toBeVisible();
    await expect(page.locator('calendar-wc button[data-date="2026-06-01"]')).toHaveCount(0);
  });

  test('a value set before the calendar is connected is selected, in sight and readable at once; a reset clears it', async ({ page }) => {
    await loadForm(page, '<form id="f"></form>', '#f');
    await page.waitForFunction(() => customElements.get('calendar-wc'));
    const readBeforeConnect = await page.evaluate(() => {
      const el = /** @type {any} */ (document.createElement('calendar-wc'));
      el.setAttribute('name', 'v');
      el.setAttribute('data-selection', 'single');
      el.value = '2026-09-21';
      const read = el.value;
      /** @type {HTMLElement} */ (document.getElementById('f')).append(el);
      return read;
    });
    expect(readBeforeConnect).toBe('2026-09-21');
    await expect(page.locator('calendar-wc td[data-selected] button[data-date="2026-09-21"]')).toBeVisible();
    expect(await entries(page)).toEqual(['2026-09-21']);
    // A value a script set is not a default, as it is not for a native input.
    await page.evaluate(() => /** @type {HTMLFormElement} */ (document.getElementById('f')).reset());
    expect(await entries(page)).toEqual(['']);
    await expect(page.locator('calendar-wc td[data-selected]')).toHaveCount(0);
  });

  test('with several months shown, a date already in view does not shift the view', async ({ page }) => {
    await loadForm(page, '<form id="f"><calendar-wc name="v" data-selection="single" data-months="3" data-month="4" data-year="2026"></calendar-wc></form>', 'calendar-wc[data-upgraded]');
    await set(page, '2026-06-10');
    await expect(page.locator('calendar-wc td[data-selected] button[data-date="2026-06-10"]')).toBeVisible();
    await expect(page.locator('calendar-wc button[data-date="2026-04-01"]')).toBeVisible();
  });

  test('the tab stop follows a value set in the month on show', async ({ page }) => {
    await loadForm(page, calendar('single'), 'calendar-wc[data-upgraded]');
    await set(page, '2026-04-18');
    await expect(page.locator('calendar-wc button[data-date="2026-04-18"]')).toHaveAttribute('tabindex', '0');
    await expect(page.locator('calendar-wc button[data-date][tabindex="0"]')).toHaveCount(1);
  });

  test('the setter uses the mode the calendar was set up with, as the rest of it does', async ({ page }) => {
    await loadForm(page, calendar('single'), 'calendar-wc[data-upgraded]');
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('calendar-wc')).setAttribute('data-selection', 'range'));
    expect(await set(page, '2026-04-10/2026-04-12')).toBeNull();
    expect(await set(page, '2026-04-20')).toBe('2026-04-20');
    expect(await entries(page)).toEqual(['2026-04-20']);
  });

  test('a range start alone is marked tentative, and setting, restoring and resetting fire no calendar:select', async ({ page }) => {
    await loadForm(page, calendar('range'), 'calendar-wc[data-upgraded]');
    const result = await page.evaluate(() => {
      const el = /** @type {any} */ (document.querySelector('calendar-wc'));
      let fired = 0;
      el.addEventListener('calendar:select', () => { fired += 1; });
      el.value = '2026-04-12';
      const tentative = el.getAttribute('data-tentative');
      el.value = '2026-04-10/2026-04-12';
      const stillTentative = el.hasAttribute('data-tentative');
      el.formStateRestoreCallback('2026-04-14/2026-04-16', 'restore');
      const restored = el.value;
      /** @type {HTMLFormElement} */ (document.getElementById('f')).reset();
      return { tentative, stillTentative, restored, fired, afterReset: el.value };
    });
    expect(result).toEqual({ tentative: '2026-04-12', stillTentative: false, restored: '2026-04-14/2026-04-16', fired: 0, afterReset: null });
  });
});

// ── A component that starts with a value ─────────────────────────────

/** What it shows is what it submits, and a reset returns to it. `other` is a value to change to. */
const PREFILLED = [
  { id: 'chat-input', tag: 'chat-input', value: 'Draft text', other: 'Hello', markup: '<chat-input name="v"><textarea aria-label="Message">Draft text</textarea></chat-input>' },
  { id: 'comment-box', tag: 'comment-box', value: 'The existing comment', other: 'Hello', markup: '<comment-box name="v" label="Comment" value="The existing comment"></comment-box>' },
  { id: 'date-picker', tag: 'date-picker', value: '2026-04-15', other: '2026-05-01', markup: '<label for="d">Date</label><date-picker><input type="date" id="d" name="v" value="2026-04-15"></date-picker>' },
  { id: 'time-picker', tag: 'time-picker', value: '09:30', other: '10:45', markup: '<label for="t">Time</label><time-picker><input type="time" id="t" name="v" value="09:30"></time-picker>' },
  { id: 'combo-box', tag: 'combo-box', value: 'ca', other: 'us', markup: '<label for="cb">Country</label><combo-box value="ca"><input id="cb" name="v"><ul><li data-value="us">United States</li><li data-value="ca">Canada</li></ul></combo-box>' },
  { id: 'star-rating', tag: 'star-rating', value: '4', other: 2, markup: '<star-rating name="v" label="Rating" value="4"></star-rating>' },
];

for (const control of PREFILLED) {
  test(`${control.id}: a starting value is submitted as it is shown, and a reset returns to it`, async ({ page }) => {
    await loadForm(page, `<form id="f">${control.markup}</form>`, `${control.tag}[data-upgraded]`);
    await expect.poll(() => entries(page)).toEqual([control.value]);
    expect(String(await page.evaluate((tag) => /** @type {any} */ (document.querySelector(tag)).value, control.tag))).toBe(control.value);
    await page.evaluate(([tag, value]) => { /** @type {any} */ (document.querySelector(tag)).value = value; }, [control.tag, control.other]);
    expect(await entries(page)).toEqual([String(control.other)]);
    await page.evaluate(() => /** @type {HTMLFormElement} */ (document.getElementById('f')).reset());
    expect(await entries(page)).toEqual([control.value]);
  });
}

// ── A value set before the component's class is defined ──────────────

for (const control of CONTROLS.filter((c) => c.id in SET)) {
  test(`${control.id}: a value set before the component is defined is applied, not left hiding the real one`, async ({ page }) => {
    // The inline script runs while the page is parsed; the module that
    // defines the component runs after.
    await loadForm(page, `<form id="f">${control.markup}</form>
      <script>document.querySelector('${control.tag}').value = ${JSON.stringify(SET[control.id])};</script>`, `${control.tag}[data-upgraded]`);
    await expect.poll(() => entries(page)).toEqual([String(SET[control.id])]);
    const state = await page.evaluate((tag) => {
      const el = /** @type {any} */ (document.querySelector(tag));
      return { own: Object.hasOwn(el, 'value'), value: String(el.value) };
    }, control.tag);
    expect(state).toEqual({ own: false, value: String(SET[control.id]) });
  });
}

test('a property set before definition waits for the first set-up that succeeds; a read-only one is uncovered; others are left alone', async ({ page }) => {
  await loadForm(page, `<x-early id="x"></x-early>
    <script>
      const early = document.getElementById('x');
      early.value = 'early';
      early.label = 'in front of the getter';
      early.note = 'not a property of the class';
    </script>
    <script type="module">
      import { VBElement } from '/src/lib/vb-element.js';
      customElements.define('x-early', class extends VBElement {
        #value = 'initial';
        setup() { return this.hasAttribute('data-ready'); }
        get value() { return this.#value; }
        set value(v) { this.#value = 'set:' + v; }
        get label() { return 'from the class'; }
      });
    </script>`, '#x');
  await page.waitForFunction(() => customElements.get('x-early'));
  const read = () => page.evaluate(() => {
    const x = /** @type {any} */ (document.getElementById('x'));
    return { value: x.value, label: x.label, note: x.note, own: Object.keys(x) };
  });
  // setup() refused, so the value is held; the properties no longer hide the class's.
  expect(await read()).toEqual({ value: 'initial', label: 'from the class', note: 'not a property of the class', own: ['note'] });
  await page.evaluate(() => {
    const x = /** @type {any} */ (document.getElementById('x'));
    x.setAttribute('data-ready', '');
    x._reinit();
  });
  expect((await read()).value).toBe('set:early');
});

test('calendar-wc: after an early value the grid, the value and the form agree, and a click changes all three', async ({ page }) => {
  await loadForm(page, `<form id="f"><calendar-wc name="v" data-selection="single" data-month="4" data-year="2026"></calendar-wc></form>
    <script>document.querySelector('calendar-wc').value = '2026-04-15';</script>`, 'calendar-wc[data-upgraded]');
  await expect(page.locator('calendar-wc td[data-selected] button[data-date="2026-04-15"]')).toBeVisible();
  await page.locator('calendar-wc button[data-date="2026-04-22"]').click();
  expect(await entries(page)).toEqual(['2026-04-22']);
  expect(await page.evaluate(() => /** @type {any} */ (document.querySelector('calendar-wc')).value)).toBe('2026-04-22');
});

// ── Restore: the empty value, unknown values, and a real Back ────────

test('combo-box: a restored empty value clears a starting selection', async ({ page }) => {
  await loadForm(page, `<form id="f"><label for="cb">Country</label><combo-box name="v" value="us"><input id="cb">
    <ul><li data-value="us">United States</li><li data-value="ca">Canada</li></ul></combo-box></form>`, 'combo-box[data-upgraded]');
  expect(await entries(page)).toEqual(['us']);
  await page.evaluate(() => /** @type {any} */ (document.querySelector('combo-box')).formStateRestoreCallback('', 'restore'));
  expect(await entries(page)).toEqual(['']);
  await expect(page.locator('#cb')).toHaveValue('');
});

test('chat-input: a restored empty value clears a starting text', async ({ page }) => {
  await loadForm(page, '<form id="f"><chat-input name="v"><textarea aria-label="Message">Draft text</textarea></chat-input></form>', 'chat-input[data-upgraded]');
  expect(await entries(page)).toEqual(['Draft text']);
  await page.evaluate(() => /** @type {any} */ (document.querySelector('chat-input')).formStateRestoreCallback('', 'restore'));
  expect(await entries(page)).toEqual(['']);
  await expect(page.locator('chat-input textarea')).toHaveValue('');
});

test('combo-box multiple: a restore keeps to the options unless typed entries are allowed, respects max, and announces nothing', async ({ page }) => {
  const multiple = (attrs) => `<form id="f"><label for="cm">Tags</label><combo-box name="v" multiple ${attrs}><input id="cm">
    <ul><li data-value="js">JavaScript</li><li data-value="css">CSS</li></ul></combo-box></form>`;
  const restore = (values) => page.evaluate((list) => {
    const data = new FormData();
    for (const value of list) data.append('v', value);
    /** @type {any} */ (document.querySelector('combo-box')).formStateRestoreCallback(data, 'restore');
  }, values);

  await loadForm(page, multiple(''), 'combo-box[data-upgraded]');
  await restore(['js', 'not-an-option']);
  expect(await entries(page)).toEqual(['js']);
  await page.waitForTimeout(100); // an announcement is written a frame late
  await expect(page.locator('combo-box [data-combobox-live]')).toHaveText('');

  await loadForm(page, multiple('custom'), 'combo-box[data-upgraded]');
  await restore(['js', 'typed by hand']);
  expect(await entries(page)).toEqual(['js', 'typed by hand']);

  await loadForm(page, multiple('max="1"'), 'combo-box[data-upgraded]');
  await restore(['js', 'css']);
  expect(await entries(page)).toEqual(['js']);
});

test('combo-box multiple with no name submits nothing', async ({ page }) => {
  await loadForm(page, `<form id="f"><input name="other" value="x" aria-label="Other"><label for="cm">Tags</label>
    <combo-box multiple><input id="cm"><ul><li data-value="js">JavaScript</li></ul></combo-box></form>`, 'combo-box[data-upgraded]');
  await page.locator('#cm').fill('Java');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('combo-box .tag')).toHaveCount(1);
  expect(await page.evaluate(() => [...new FormData(/** @type {HTMLFormElement} */ (document.getElementById('f')))].map(([k, v]) => `${k}=${v}`))).toEqual(['other=x']);
});

/** The name on the host: the layout every browser restores (see form-association in the docs). */
const HOST_NAMED = {
  'date-picker': '<label for="d">Date</label><date-picker name="v"><input type="date" id="d"></date-picker>',
  'time-picker': '<label for="t">Time</label><time-picker name="v"><input type="time" id="t"></time-picker>',
  'color-picker': '<label for="c">Colour</label><color-picker name="v"><input type="color" id="c" value="#6366f1"></color-picker>',
  'combo-box': '<label for="cb">Country</label><combo-box name="v"><input id="cb"><ul><li data-value="us">United States</li><li data-value="ca">Canada</li></ul></combo-box>',
};

for (const control of CONTROLS.filter((c) => c.id in SET)) {
  test(`${control.id}: the browser restores it after Back`, async ({ page }) => {
    await serveSource(page);
    const id = Math.random().toString(36).slice(2);
    const shell = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
      <link rel="stylesheet" href="/src/main.css"><script type="module" src="/src/main.js"></script>
      </head><body><main>${body}</main></body></html>`;
    const serve = (name, body) => page.route(`**/__face-${name}-${id}.html`, (route) => route.fulfill({
      status: 200, contentType: 'text/html; charset=utf-8', body: shell(body),
    }));
    await serve('form', `<form id="f"><input name="first" aria-label="First">${HOST_NAMED[control.id] ?? control.markup}</form>`);
    await serve('next', '<h1>Next</h1>');

    await page.goto(`/__face-form-${id}.html`);
    await page.waitForSelector(`${control.tag}[data-upgraded]`, { state: 'attached' });
    await page.fill('[name="first"]', 'typed');
    await page.evaluate(([tag, value]) => { /** @type {any} */ (document.querySelector(tag)).value = value; }, [control.tag, SET[control.id]]);
    await page.goto(`/__face-next-${id}.html`);
    await page.goBack();
    await page.waitForSelector(`${control.tag}[data-upgraded]`, { state: 'attached' });
    await expect(page.locator('[name="first"]')).toHaveValue('typed');
    await expect.poll(() => entries(page)).toEqual([String(SET[control.id])]);
  });
}
