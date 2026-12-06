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
import { loadForm } from '../support/form-page.js';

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
  const markup = CONTROLS.find((c) => c.id === 'combo-box-multiple').markup;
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
});
