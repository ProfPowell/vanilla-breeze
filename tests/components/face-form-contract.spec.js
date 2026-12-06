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
