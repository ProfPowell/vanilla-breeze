# Form Next step 3: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Vanilla Breeze forms one written contract and one implementation of it: real methods, JSON, request headers, response handling by status and content type, a form that re-renders itself from the server's HTML, and first-party endpoints that work with and without script.

**Architecture:** A dependency-free module, `src/lib/form-request.js`, turns a form into a request and a response into one of seven outcomes. The form coordinator keeps the gate and gains the rendering and the two new events. A small server helper, `functions/_lib/go/form.js`, reads any of the encodings into one structure and answers a navigation and a `fetch()` differently where it must. One conformance suite sends each case twice, with script off and in fetch mode, to a test endpoint built on that helper. The work ships in four parts, each usable on its own.

**Tech Stack:** Vanilla JavaScript modules; the Fetch API `Request` and `Response` on the server (Cloudflare Pages Functions, Node 22 for tests); `node:test` for unit tests; Playwright (headless, working tree served from disk) for behaviour tests.

**Spec:** [form-next-design.md](./form-next-design.md). This plan implements section 9, step 3. It argues from sections 2 (ground rules), 3.5 (V4, V10, V11), 4 (the model, the events, the server contract), 5.1 to 5.5, 6 (acceptance criteria), 7 (security), 8 (where the work lands) and decisions 1 to 5 and 7. Beads: `nklgk` (Part A), `rm4gq` (Part B), `v6egt` (Part C), `bv9q9` (Part D), `to4b9` (the plan).

## Global Constraints

- "Every feature states what happens without JavaScript" (ground rule 1). A header cannot be sent without script, so nothing essential may depend on one.
- "One owner per submission" (ground rule 4). Exactly one piece of code sends a given form.
- "Same markup, same request" (ground rule 5). Fetch mode sends what the browser would: GET when `method` is missing, urlencoded unless `enctype` says otherwise (decision 5).
- "A failure never costs the user their input" (ground rule 7): a request that fails, times out or is refused leaves every field, every selected file and any saved draft as it was.
- "First party by default" (ground rule 8). Cookies, promoted headers and rendered HTML stay within the page's own origin.
- No identifying request header by default (decision 3). Errors are RFC 9457 problem JSON; the reader also accepts a map of name to message (decision 4).
- Response HTML is rendered only from the page's own origin, without the sanitiser, and scripts in it do not run.
- `src/lib/form-request.js` imports nothing. This repository does not depend on html-star.
- A form's `id`, `action`, `method` and `enctype` are read with `getAttribute`. The properties of the same names are replaced by a control that has that name.
- No new dependencies. Platform APIs only.
- Vanilla Breeze is pre-release: breaking changes are fine, and no compatibility shims or redirects are added.
- Behaviour tests are headless Playwright specs under `tests/components/`. No browser MCP tools.
- Commits are small, conventional, made on `work/next`, and every message ends with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Documentation ships in the same task as the behaviour it describes. Demos use no `<div>`.
- If a bundle goes over budget, raise the limit in `scripts/bundle-budget.config.json` with a dated `_comment_*` entry. Do not trim code to fit.
- Only this repository changes. html-star and the other sibling repositories are not touched, and the five untracked files in the working tree are left alone.

## Review Focus

Each line names an input the design implies and a reasonable expectation. The test that pins it is in the task named at the end of the line.

1. A `formdata` listener that changes or adds an entry (a normaliser, a third-party script): the JSON body carries the listener's value, as the urlencoded body would. Task 8.
2. A form with a control named `id`, `action`, `method` or `elements` (an edit form with `<input name="id">` is common): the request is built from the form's own attributes, and the form is still found in a response by its own `id`. Tasks 9 and 21.
3. Field names written to hurt a server (`a[999999999]`, `__proto__[x]`, forty brackets deep): no large allocation, no changed prototype, never a 500. Task 6.
4. A `vb:request` listener that leaves something that is not a `Request`, and a promoted header value the browser refuses (a line break, a character outside Latin-1): nothing is sent, the form is released, and the form-level error shows. Task 11.
5. A time limit that passes while the response body is still arriving, and a second submit during a `busy` delay: one failure message, no late rendering, no second request. Task 18.

## Calls made in this plan

The design left these to the builder, or this plan narrows them. Each is a decision a reviewer may want to change before work starts.

| Call | Chosen | Why |
| --- | --- | --- |
| Shape of the work | Four parts (A components, B request, C response, D server and first-party forms). Each ends with its own gates, review, push and live check | Step 3 is larger than steps 1 and 2 together. Each part is usable without the next |
| V11, what "agree" means | A component submits what its native counterpart submits: a text-like one always sends one entry (empty text when empty), a choice-like one sends nothing when nothing is chosen. Reset and restore work for all but one | Ground rule 5. It also keeps the JSON shape stable: a key does not appear and disappear with the value |
| V11, validity | Left out, bead `6i7jz`. All ten expose the same validity surface through `VBElement`, but not the same constraints: `stepper-wc` and `calendar-wc` set no validity, and `chat-input` has no `required` | The request code does not depend on it, and whether `required` applies is a decision per component |
| V11, `combo-box` vocabulary | Left out, bead `cd2qi`. Without script it submits typed text, upgraded it submits `data-value` | It needs a markup decision (a native `<select>` as the no-script form, or the label as the value). That is component design, not request code |
| `slide-accept` | Not restored after Back | A confirmation is given afresh |
| The contract document | `admin/specs/form-submission-v1.md`, one numbered rule per row of the rule table in task 4. A unit test fails when a rule is cited by no test | "Written so a test suite can be derived from it" (section 8) |
| Name paths, client and server | Two implementations (`form-request.js`, `functions/_lib/go/form.js`) held together by one vector file both test suites read | The client module must import nothing, and the starter kits copy the server module as it is |
| Path limits | An index above 999, or more than 8 segments, makes the whole name one literal key. `__proto__`, `constructor` and `prototype` are ordinary keys in containers with no prototype | Review Focus 3. The design is silent |
| Where JSON values come from | From the form data set, so a `formdata` listener counts. The controls decide shape and type only | Step 5 submits canonical values through `formdata`; the encodings must not disagree |
| `data-value-type` at the gate | Checked on every coordinated form, whatever its encoding. A value that cannot be coerced makes the control invalid with `data-message-value-type`, default "Enter a valid value." | The attribute says what the value is. With `formnovalidate` the text is sent as it is (section 5.2) |
| Numbers in a text field | `data-value-type="number"` and `"integer"` read the page locale's separators (nearest `[lang]`, then `<html lang>`, then the browser) | Section 6 lists it as an acceptance criterion |
| A file with the default encoding | The file's name is sent, as the browser does, and the console says so once per submission | Decision 5. The lint rule that catches it (`vb/form-file-enctype`) is step 4, so a console line covers the gap |
| Promoted headers | `Content-Type` and `Accept` are refused along with the names the browser forbids | `enctype` and `data-response` own them |
| An unknown `data-response` | An authoring error: nothing is sent | The same treatment as an unknown method (V2) |
| Rendering HTML | Only with `data-response="html"`, which is the default | A JSON client that is handed a site's fallback page must not have it swapped into the form |
| Full page or fragment | The content of `<main>` when the response has one, else the content of `<body>` | A parsed fragment has no `<main>`, so one rule serves both. The design left this open |
| `data-success` on a replaced form | Set on the old form just before it is replaced, when the status is 2xx and the response was not reached by a redirect | Draft autosave watches that attribute. A 422 re-render keeps the draft, and so does a redirect back to the form, which step 2 chose not to count as acceptance |
| The form during a navigation | Released before `vb:response`, as the design says, then held again while the coordinator navigates | Step 2's protection against a second send on the way out stays |
| A problem's `title` | Shown only when the problem has a `type` of its own. For `about:blank` the title is the status phrase, which says nothing to a user | RFC 9457 section 4.2.1 |
| Messages | `data-message-network` stays for a failure. New: `data-message-timeout`, `-denied`, `-busy`, `-too-large`, `-rejected`, `-sending`, `-value-type`. Each default says what to do next | Section 6. Renaming the existing attribute would break authored translations for nothing |
| A `busy` delay | `Retry-After` in seconds or as a date, capped at 60 seconds | The design gives no cap. A server must not be able to lock a form for an hour |
| Server-rendered errors (V10) | A `<form-field>` that upgrades with `data-invalid` and text in its error output holds that text as a server message, exactly as `setError()` would. It is not adopted as the fallback. The coordinator clears every held message at the next submit | No new attribute: the design says a server uses the markup the client produces |
| A server-rendered summary | Left as the server wrote it until the next submit | It may list things no control carries. This is also what a page without script shows |
| The time limit | 30 seconds without files, none with files, `data-timeout` in milliseconds, `0` for none | The design's proposal. The number is not confirmed yet; it is one constant |
| Server helper | `readForm`, `acceptsHtml`, `isNavigation`, `seeOther`, `invalid`, `refuse` and `page` in `functions/_lib/go/form.js`. `seeOther` answers a navigation with 303 and a `fetch()` with 204 and `Location` | Section 8 names `readForm`, `seeOther` and `invalid`. The others are what the endpoints need to answer a navigation readably |
| After a valid first-party post | 303 to `CONTACT_DONE_URL` or `NEWSLETTER_DONE_URL` when set (a path on this site). When unset, a small generated confirmation page | "A page named in its own configuration, never by a field in the request" (section 4.4). Unset must still work |
| Error format of the other services | `/go/newsletter` moves to problem JSON with the form endpoints. `/go/notify`, `/go/feed` and `/go/email` keep the `/go` envelope | Decision 4 covers form endpoints. Moving the rest is its own change to `notification-wc` and the service page, and can be a follow-up task |
| Cross-site check | On every unsafe `/go` route: newsletter and notify join contact. `Access-Control-Allow-Origin: *` stays on reads (`/go/feed`, the notify GETs) and comes off everything under `/go/newsletter` | Section 7. Newsletter preferences are personal data |
| Email and newsletter utilities | The coordinator sends and renders. Each utility only swaps in its service URL and payload (`vb:request`) and re-fires its own events (`vb:response`). `[data-vb-email-status]`, `[data-vb-newsletter-status]`, their message attributes and their loading labels go away for these forms. Newsletter preferences mode is unchanged | Section 8: "reuse the gate, the serialiser, the in-flight guard and the status regions". One set of strings (section 6) |
| Where the documentation goes | `form.html`, the contract document and the service contracts page. Attribute pages for the four new attributes wait for step 4, with the pages `data-validate` and `data-submit` still lack | Step 4 owns that structure (`ctagb`) |

## Not in this plan

- Step 4: attribute pages, patterns, agent documents, the `vb-check` rules of section 5.7, and the live demo endpoints.
- Step 5: `data-normalize`, the mask rework, messages resolved up to `<html>`, and the small runtime additions.
- Step 6 (schema tooling) and step 7 (html-star, `<template for>`).
- Mail to an address a visitor typed. It needs confirmed opt-in designed first.
- A rate limit or bot check on `/go/contact` (`38j08`), Reply-To (`34z2n`), the `combo-box` vocabulary (`cd2qi`), and which constraints each form-associated component supports (`6i7jz`).
- The cross-site check on `functions/api/analytics/*`. Those are beacons, not forms.
- Use by a third party (section 7), and QUERY.

## File map

| File | Change | Responsibility |
| --- | --- | --- |
| `src/web-components/{chat-input,date-picker,time-picker,combo-box,calendar-wc}/logic.js` | modify | Part A: empty value, reset, restore |
| `admin/specs/form-submission-v1.md` | create | The contract, as numbered rules |
| `src/lib/form-request.js` | create | Request plan, JSON serialiser, outcome and error readers. Imports nothing |
| `functions/_lib/go/form.js` | create | Server helper: read a form, answer a navigation or a `fetch()` |
| `tests/fixtures/form-contract/paths.json` | create | Name path vectors, read by client and server tests |
| `scripts/test-server-contract.mjs`, `scripts/test-server-forms.mjs` | create, modify | Contract routes built on the helper; an `answer` route that returns what its query says |
| `tests/support/form-page.js` | modify | Load a fixture with script off; read what the contract route received |
| `src/lib/form-coordinator.js` | modify | Send through `form-request.js`; outcomes, states, messages, events, time limit, re-render |
| `src/web-components/form-field/logic.js` | modify | V10: a server-rendered message |
| `src/lib/sanitize-html.js` | modify | Strip the new control attributes from untrusted content |
| `scripts/build-cdn.js`, `package.json`, `scripts/bundle-budget.config.json` | modify | `vanilla-breeze/form-request` export |
| `functions/_lib/go/{contact,newsletter,notify,shared}.js`, routes under `functions/go/` | modify | Form posts, cross-site check, problem JSON |
| `admin/reference-implementations/**` | modify | The same contract in the three starter kits |
| `src/utils/email-form-init.js`, `src/utils/newsletter-form-init.js` | modify | Adapters over the coordinator |
| `site/src/pages/docs/elements/native/form.html`, `site/src/pages/docs/extensibility/{form-association,service-contracts}.html`, the two utility pages, `admin/reference/syntax.md`, `.claude/skills/validation/SKILL.md`, `CHANGELOG.md` | modify | Documentation |

## Shipping a part

Every part ends with the same procedure, named "ship" in its last task.

1. Fast gates first, about 90 seconds: `npm run build`, `npm test`, `npm run typecheck`, `npm run lint:js`, `npm run lint:html`, `npm run lint:doc-classes`, `npm run conformance`, `npm run validate:api && npm run check:api-drift`, `npm run lint:theme-tokens`, `npm run budget`, `npm run check:links`. All exit 0 before any browser suite starts.
2. `npm run test:components`, then `npm run test:visual`. Run `npm run test:elements` when the part changed a component or a stylesheet (Parts A and C).
3. An independent review of the part's commits. One fix pass, each fix with a test seen to fail first.
4. Commit the build output (`dist/`, `site/data/page-dates.json`, the sitemap, `src/htmlvalidate/data-attributes.cjs`). Check `git status --porcelain dist | grep '^??'` for a new file that must be committed.
5. `git fetch -q origin && [ -z "$(git log --oneline HEAD..origin/main)" ] && git push -q origin work/next work/next:main`. Watch the CI run to the end, then check `npx wrangler pages deployment list --project-name vanilla-breeze` for `Failure`.
6. A live check that can be trusted: a headless script that lets only GET requests through and asserts behaviour only the new bundle has. It must pass against the local build and fail against the live site before the deployment switches. The published `/cdn/sw.js` carries the built commit.
7. Close the part's bead and push the tracker commit.

---

# Part A: one rule for what a component submits (V11)

Start: `bd update nklgk --claim`.

The rule: a form-associated component submits what its native counterpart submits.

| Component | Kind | With nothing chosen | Reset | Restore | Changes here |
| --- | --- | --- | --- | --- | --- |
| `chat-input` | text | `name=` | yes | yes | empty value |
| `comment-box` | text | `name=` | yes | yes | none |
| `date-picker` | text | `name=` | yes | yes | empty value |
| `time-picker` | text | `name=` | yes | yes | empty value |
| `stepper-wc` | text | its value | yes | yes | none |
| `color-picker` | text | its colour | yes | yes | none |
| `combo-box` | text | `name=` | yes | yes | empty value; the saved state is the value |
| `combo-box multiple` | choice | no entry | yes | yes | restore |
| `star-rating` | choice | no entry | yes | yes | none |
| `slide-accept` | choice | no entry | yes | no | none |
| `calendar-wc` | text | `name=` | yes | yes | empty value, a `value` setter, reset, restore |

### Task 1: What a component submits before the user touches it

**Files:**
- Create: `tests/components/face-form-contract.spec.js`
- Modify: `src/web-components/chat-input/logic.js` (`#syncFormValue`), `src/web-components/date-picker/logic.js` (`#syncFormValue`), `src/web-components/time-picker/logic.js` (`#syncFormValue`), `src/web-components/combo-box/logic.js` (`#syncFormValue`), `src/web-components/calendar-wc/logic.js` (`#syncFormValue`)

**Interfaces:**
- Produces: `CONTROLS`, the table of the eleven cases, and `entries(page, formId)`, both used again by task 2 in the same file.

- [ ] **Step 1: Write the failing test**

```js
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
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx playwright test tests/components/face-form-contract.spec.js --project=desktop --reporter=line`
Expected: 5 failed (`chat-input`, `date-picker`, `time-picker`, `combo-box`, `calendar-wc`: received `[]`, expected `[""]`), 6 passed. If one of the six fails too, the table at the head of this part is still what it must do.

- [ ] **Step 3: Make the five components submit an empty entry**

In each `#syncFormValue`, pass the empty string where `null` is passed for "no value": `setFormValue(val)` in `chat-input`, `date-picker` and `time-picker`; `setFormValue('')` in `combo-box` single mode; `setFormValue(this.value ?? '')` in `calendar-wc`. `combo-box` in `multiple` mode keeps `null`.

- [ ] **Step 4: Run the test and the components' own specs**

Run: `npx playwright test tests/components/face-form-contract.spec.js tests/components/chat-input.spec.js tests/components/date-picker-review.spec.js tests/components/combo-box.spec.js tests/components/combo-box-review.spec.js tests/components/calendar-wc-review.spec.js tests/components/f-validity-surface.spec.js --reporter=line`
Expected: all pass. A spec that asserted the old `null` behaviour is updated to the table above.

- [ ] **Step 5: Commit**

```bash
git add tests/components/face-form-contract.spec.js src/web-components
git commit -m "fix(forms)!: an empty text-like component submits an empty value, as its native counterpart does"
```

### Task 2: Reset and restore

**Files:**
- Modify: `tests/components/face-form-contract.spec.js`, `src/web-components/combo-box/logic.js` (`#syncFormValue`, `formStateRestoreCallback`), `src/web-components/calendar-wc/logic.js` (new `set value`, `formResetCallback`, `formStateRestoreCallback`)

**Interfaces:**
- Produces: `calendar-wc` gains `set value(v: string | null)`: an ISO date, `start/end` for a range, dates separated by spaces for `multi`; `''` or `null` clears. A malformed value is ignored.

- [ ] **Step 1: Write the failing tests**

Append to the spec. The page records what each component saves, so a second copy can be restored from it.

```js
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
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/face-form-contract.spec.js --project=desktop --reporter=line`
Expected: failures for `combo-box` (restore: the saved state is the label "Canada"), `combo-box multiple` (restore does nothing) and `calendar-wc` (no `value` setter, no reset, no restore). The other components pass.

- [ ] **Step 3: Fix `combo-box`**

Single mode saves the value as its state: `setFormValue(this.#selectedValue)`. In `multiple` mode `formStateRestoreCallback(state)` reads the values from the saved `FormData` (`state.getAll(name)`), and adds each as a tag with its option's label, or the value itself for a typed entry, without firing `combo-box:change`.

- [ ] **Step 4: Give `calendar-wc` a value setter, reset and restore**

`set value(v)` parses by `data-selection` as the interface above says, updates the selection and the grid, and syncs the form value. The value at the end of the first setup is the reset target. `formResetCallback()` sets it; `formStateRestoreCallback(state)` sets `state` when it is a string.

- [ ] **Step 5: Run the tests**

Run: `npx playwright test tests/components/face-form-contract.spec.js tests/components/combo-box.spec.js tests/components/combo-box-review.spec.js tests/components/calendar-wc-review.spec.js tests/components/calendar-wc-data-api.spec.js --reporter=line`
Expected: all pass, both viewports.

- [ ] **Step 6: Commit**

```bash
git add tests/components/face-form-contract.spec.js src/web-components/combo-box src/web-components/calendar-wc
git commit -m "fix(combo-box,calendar-wc): reset and restore return the value that was saved"
```

### Task 3: Document the rule and ship Part A

**Files:**
- Modify: `site/src/pages/docs/extensibility/form-association.html`, the five components' pages under `site/src/pages/docs/elements/web-components/` (`chat-input.html`, `date-picker.html`, `time-picker.html`, `combobox.html`, `calendar-wc.html`), `CHANGELOG.md`

- [ ] **Step 1: Write the documentation**

`form-association.html`: replace the "pass `null` when empty" advice in the template and in step 3 with the rule and the table at the head of this part, under a heading "What an empty component submits". On each of the five component pages add one sentence to its form section: "With nothing entered it submits an empty value under its name, as the native input does." On `calendar-wc.html` also document the `value` setter. `CHANGELOG.md`, under `### Changed`: "**An empty `date-picker`, `time-picker`, `chat-input`, single `combo-box` and `calendar-wc` submit an empty value (breaking).** They used to submit nothing, where the native input they stand for submits `name=`. `combo-box` and `calendar-wc` now restore their value after Back, and `calendar-wc` resets with its form and has a `value` setter."

- [ ] **Step 2: Ship**

Follow "Shipping a part". Live check: on the published `date-picker` page, `new FormData(form).getAll(name)` for an empty picker is `['']` (it is `[]` before the deployment).

```bash
git add site/src/pages/docs CHANGELOG.md
git commit -m "docs(forms): what an empty form-associated component submits"
bd close nklgk --reason="Form Next step 3, Part A: docs/plans/2026-12-05-001-feat-form-next-step-3-plan.md"
```

---

# Part B: the contract and the request

Start: `bd update rm4gq --claim`.

### Task 4: The contract document

**Files:**
- Create: `admin/specs/form-submission-v1.md`
- Modify: `admin/INDEX.md` (one line under the specs)

**Interfaces:**
- Produces: the rule ids below. Every later test names the rules it pins in its title, in square brackets, for example `[F-M2 F-M5]`.

- [ ] **Step 1: Write the document**

One section per group. Each rule is one sentence, followed where it helps by the example from the design section named in the group heading. The document also carries the three `Accept` strings, the refused header names, the value table of section 5.2, the outcome table, the error markup a server renders (section 5.4) and the default messages (task 16). Its status line says "version 1, Vanilla Breeze only; html-star adopts it in its own step".

| Id | Rule |
| --- | --- |
| | **Method and address (section 5.1)** |
| F-M1 | The native method is the submitter's `formmethod`, else the form's `method`, else `get`. |
| F-M2 | A `_method` entry is honoured only when the native method is `post`. Its value is `put`, `patch` or `delete`, in any case. |
| F-M3 | Any other `_method` value, and a `method` other than `get`, `post`, `put`, `patch` or `delete`, is an authoring error: nothing is sent, the form-level error shows, the console names the element. |
| F-M4 | When a hidden field and the clicked button both name `_method`, the button's value is used and the console says so. |
| F-M5 | The `_method` entry is not sent. |
| F-M6 | PUT and PATCH carry the body a POST would. GET and DELETE carry none: their entries are the query string. |
| F-M7 | The address is the submitter's `formaction`, else the form's `action`, else the page's own address. Method, address and encoding are read from attributes. |
| | **Encoding (section 5.2)** |
| F-E1 | The encoding is the submitter's `formenctype`, else the form's `enctype`, else `application/x-www-form-urlencoded`. |
| F-E2 | The encodings are urlencoded, `multipart/form-data`, `text/plain` and `application/json`. Any other is an authoring error. |
| F-E3 | A JSON form with a file selected is sent as multipart. |
| F-E4 | urlencoded and `text/plain` send a file's name, as the browser does. |
| | **Name paths (section 5.2)** |
| F-N1 | `a[b]` is an object key, `a[0]` an array index, and a trailing `a[]` appends. |
| F-N2 | A malformed path is one literal key: a name that starts with `[`, an unclosed `[`, text after `]`, or `[]` that is not last. |
| F-N3 | An index is 0 to 999 and a path has at most 8 segments. Beyond either, the name is one literal key. |
| F-N4 | `__proto__`, `constructor` and `prototype` are ordinary keys. No prototype changes. |
| F-N5 | A second value for the same place makes a list of both. A key under a list turns the list into an object keyed by its indices. A container under a plain value keeps that value under the empty key. |
| | **JSON values (section 5.2)** |
| F-J1 | Text-like inputs, `textarea`, `hidden`, date and time inputs give a string. |
| F-J2 | `type="number"` and `type="range"` give a number, `null` when empty. |
| F-J3 | One checkbox with no `value` attribute gives `true` or `false`. |
| F-J4 | One checkbox with a `value` attribute gives that value when checked and no key when not. |
| F-J5 | Two or more checkboxes of one name, or a name ending `[]`, give an array of the checked values, possibly empty. |
| F-J6 | A radio group gives the checked value, `null` when none is checked. |
| F-J7 | A `select` gives a string, `null` when nothing is selected. `select[multiple]` always gives an array. |
| F-J8 | A form-associated custom element gives the entries it set: none leaves the key out, one is a string, several are an array. |
| F-J9 | `data-value-type` (`string`, `number`, `integer`, `boolean`, `json`) coerces the value. One that cannot be coerced makes the control invalid; with `formnovalidate` it is sent as text. |
| F-J10 | Several controls of one plain name that are not checkboxes or radios give an array in tree order. |
| F-J11 | A hidden input and a checkbox of one name give the checkbox's value when checked and the hidden value when not. |
| F-J12 | Values are taken from the form data set, so a `formdata` listener's change is what is sent. A name no control has gives a string. |
| F-J13 | A number in a text field is read with the page locale's separators. |
| | **Headers and `Accept` (sections 5.3, 5.5)** |
| F-H1 | A control with `data-header` has its value sent as that request header and left out of the body, when the request goes to the page's own origin. |
| F-H2 | To another origin the value stays in the body and no header is added. |
| F-H3 | A name the browser forbids, an invalid name, `Content-Type` and `Accept` are authoring errors. |
| F-H4 | A `data-header` control with no `name` is a header and nothing else. |
| F-A1 | `data-response` is `html` (the default), `json` or `none` and sets `Accept`. `none` adds `Prefer: return=minimal`. Any other value is an authoring error. |
| F-A2 | No header identifies the library unless the form or the site adds one. |
| | **Events (section 4.1)** |
| F-V1 | `vb:request` fires with `{ form, submitter, request }` when the `Request` is built. A listener may change or replace `request`. Cancelling it stops the submission and releases the form. |
| F-V2 | `vb:response` fires for every submission that was sent, with `{ form, submitter, request, response, outcome, text, data }`, after the form is released. `response` is `null` when none arrived. Cancelling it means the listener rendered: the coordinator renders nothing. |
| | **Outcomes (section 5.5 and its amendment)** |
| F-O1 | No response (the network failed, or the time limit passed) is `failure`. |
| F-O2 | A followed redirect that ends on a 2xx HTML page is `redirect`; so is a 2xx with `Location` when `data-response` is `html`. The page navigates there. |
| F-O3 | With `data-response="html"`, HTML from the page's own origin that contains the form, at any status, or any other 2xx HTML, is `content`: it replaces the form. |
| F-O4 | Any other 2xx is `success`. A 205 also resets the form. |
| F-O5 | 400, 409, 412, 422 or 428 with JSON is `invalid`. |
| F-O6 | 401 and 403 are `denied`. |
| F-O7 | 429, and 503 with `Retry-After`, are `busy`: the form can be sent again after the stated delay, at most 60 seconds, or at once when none is given. |
| F-O8 | Anything else is `failure`. A 413 shows the server's `detail` when it gives one. |
| F-O9 | For a redirected response, `content` is tried before `redirect`. |
| F-O10 | A response from another origin is never rendered. Its outcome comes from the status and from JSON. |
| | **Errors (section 5.5)** |
| F-X1 | Problem JSON with an `errors` array of `{ detail, pointer }` is read. |
| F-X2 | A map of name to a message or a list of messages, under `errors`, is read. |
| F-X3 | A key and a control name match when they reduce to the same path without regard to case: `customer[email]`, `customer.email`, `Customer.Email` and `#/customer/email` are one field. |
| F-X4 | A message with no matching control, and the problem's own `detail`, go to the form-level region. No message is dropped. |
| | **States and limits (sections 5.5, 6)** |
| F-S1 | While a request is pending the form has `data-submitting` and `aria-busy="true"`, and further submits are dropped. |
| F-S2 | After a failure `data-error` holds the outcome's name: `invalid`, `denied`, `busy` or `failure`. |
| F-S3 | After acceptance the form has `data-success`. |
| F-L1 | A request without files is abandoned after 30 seconds, one with files never. `data-timeout` sets the limit in milliseconds; `0` means none. |
| F-L2 | After a time limit nothing the user entered is cleared, and the message says that no answer arrived. |
| | **The re-render (section 5.4)** |
| F-R1 | When the response has an element with the form's `id`, that element replaces the form. |
| F-R2 | Otherwise, for a 2xx, the content of the response's `<main>`, or of its `<body>` when it has no `<main>`, replaces the form. |
| F-R3 | A response that is not a 2xx and does not contain the form is not rendered. |
| F-R4 | The HTML is inserted as it is, without the sanitiser, and its scripts do not run. |
| F-R5 | Focus then goes to the visible error summary; failing that the first control with `aria-invalid="true"`; failing that an element with `autofocus`; failing that the first heading or status region. |
| F-R6 | A file input that had files keeps them in the new form. |
| F-K1 | A `<form-field data-invalid>` with text in its error output, as a server renders it, shows that text as the server's message for the value sent. It goes when the user edits the field or submits again. |
| | **The server (section 4.4)** |
| F-Z1 | A server reads the same data as urlencoded, multipart or JSON, and from the query for GET and DELETE. It treats a POST with `_method` as that method. |
| F-Z2 | It refuses an unsafe request from another site (`Sec-Fetch-Site`, then `Origin`). |
| F-Z3 | After a successful write it answers a navigation with 303 and a `fetch()` with 204 and `Location`. |
| F-Z4 | For invalid data it answers 422: a page for a client that accepts HTML, problem JSON otherwise. |
| F-Z5 | It trusts no method, type or value because the client sent it: `_method` counts on a POST only. |

- [ ] **Step 2: Check the count and commit**

Run: `grep -c '^| F-' admin/specs/form-submission-v1.md`
Expected: `68`

```bash
git add admin/specs/form-submission-v1.md admin/INDEX.md
git commit -m "docs(spec): form submission contract, version 1"
```

### Task 5: Name paths

**Files:**
- Create: `src/lib/form-request.js`, `tests/fixtures/form-contract/paths.json`, `tests/unit/form-request.test.js`

**Interfaces:**
- Produces, from `src/lib/form-request.js`:
  - `parsePath(name: string): (string | number)[] | null`. Segments; `''` as the last segment means append; `null` means malformed or over a limit.
  - `toStructure(entries: Iterable<[string, unknown]>): Record<string, unknown>`. Applies F-N1 to F-N5. Every object it makes has no prototype.
- Produces `tests/fixtures/form-contract/paths.json`: a list of `{ "name", "entries", "expect" }`, read by this task's test and by task 6's.

- [ ] **Step 1: Write the vectors**

```json
[
  { "name": "F-N1 plain", "entries": [["a", "1"]], "expect": { "a": "1" } },
  { "name": "F-N1 key", "entries": [["customer[email]", "a@example.com"]], "expect": { "customer": { "email": "a@example.com" } } },
  { "name": "F-N1 index", "entries": [["items[0][sku]", "A-100"], ["items[0][qty]", "2"]], "expect": { "items": [{ "sku": "A-100", "qty": "2" }] } },
  { "name": "F-N1 append", "entries": [["tags[]", "a"], ["tags[]", "b"]], "expect": { "tags": ["a", "b"] } },
  { "name": "F-N1 sparse", "entries": [["a[2]", "x"]], "expect": { "a": [null, null, "x"] } },
  { "name": "F-N1 leading zero is a key", "entries": [["a[01]", "x"]], "expect": { "a": { "01": "x" } } },
  { "name": "F-N2 unclosed", "entries": [["a[b", "1"]], "expect": { "a[b": "1" } },
  { "name": "F-N2 starts with bracket", "entries": [["[x]", "1"]], "expect": { "[x]": "1" } },
  { "name": "F-N2 text after bracket", "entries": [["a[b]c", "1"]], "expect": { "a[b]c": "1" } },
  { "name": "F-N2 append not last", "entries": [["a[][b]", "1"]], "expect": { "a[][b]": "1" } },
  { "name": "F-N3 index limit", "entries": [["a[1000]", "x"], ["b[999999999]", "y"]], "expect": { "a[1000]": "x", "b[999999999]": "y" } },
  { "name": "F-N3 eight segments", "entries": [["a[b][c][d][e][f][g][h]", "x"]], "expect": { "a": { "b": { "c": { "d": { "e": { "f": { "g": { "h": "x" } } } } } } } } },
  { "name": "F-N3 nine segments", "entries": [["a[b][c][d][e][f][g][h][i]", "x"]], "expect": { "a[b][c][d][e][f][g][h][i]": "x" } },
  { "name": "F-N4 proto", "entries": [["__proto__[polluted]", "yes"], ["constructor[prototype][polluted]", "yes"]], "expect": { "__proto__": { "polluted": "yes" }, "constructor": { "prototype": { "polluted": "yes" } } } },
  { "name": "F-N5 two values", "entries": [["phone", "1"], ["phone", "2"]], "expect": { "phone": ["1", "2"] } },
  { "name": "F-N5 append to a value", "entries": [["a", "1"], ["a[]", "2"]], "expect": { "a": ["1", "2"] } },
  { "name": "F-N5 key under a list", "entries": [["a[0]", "x"], ["a[b]", "y"]], "expect": { "a": { "0": "x", "b": "y" } } },
  { "name": "F-N5 container under a value", "entries": [["a", "1"], ["a[b]", "2"]], "expect": { "a": { "": "1", "b": "2" } } }
]
```

- [ ] **Step 2: Write the failing test**

```js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePath, toStructure } from '../../src/lib/form-request.js';

const VECTORS = JSON.parse(readFileSync('tests/fixtures/form-contract/paths.json', 'utf8'));
/** Compare as JSON: the structure has no prototypes, the expectation has. */
const plain = (value) => JSON.parse(JSON.stringify(value));

describe('name paths (client)', () => {
  for (const vector of VECTORS) {
    it(`[${vector.name.split(' ')[0]}] ${vector.name}`, () => {
      assert.deepEqual(plain(toStructure(vector.entries)), vector.expect);
      assert.equal(/** @type {any} */ ({}).polluted, undefined);
    });
  }

  it('[F-N1 F-N2] parsePath gives segments, or null for a name to use whole', () => {
    assert.deepEqual(parsePath('items[0][sku]'), ['items', 0, 'sku']);
    assert.deepEqual(parsePath('tags[]'), ['tags', '']);
    assert.equal(parsePath('a[b'), null);
    assert.equal(parsePath('a[1000]'), null);
  });
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/unit/form-request.test.js`
Expected: FAIL, `Cannot find module` for `src/lib/form-request.js`.

- [ ] **Step 4: Implement `parsePath` and `toStructure`**

The file starts with a header that says it imports nothing and is exported as `vanilla-breeze/form-request`. An index is a segment that matches `/^(0|[1-9]\d{0,2})$/`; digits that do not match that pattern are a key when they start with `0`, and make the name malformed otherwise.

- [ ] **Step 5: Run the test and commit**

Run: `node --test tests/unit/form-request.test.js`
Expected: 19 pass.

```bash
git add src/lib/form-request.js tests/fixtures/form-contract/paths.json tests/unit/form-request.test.js
git commit -m "feat(form-request): name paths for nested and repeated values"
```

### Task 6: The server helper

**Files:**
- Create: `functions/_lib/go/form.js`, `tests/unit/go-form.test.js`

**Interfaces:**
- Consumes: `problem(status, { detail, errors, headers })` from `functions/_lib/go/problem.js`.
- Produces, from `functions/_lib/go/form.js`:
  - `readForm(request: Request, options?: { limit?: number }): Promise<{ ok: true, method: string, encoding: 'json' | 'urlencoded' | 'multipart' | 'query', data: Record<string, unknown> } | { ok: false, status: 400 | 413, detail: string }>`. `limit` is bytes of body, default `1048576`. A body is read as urlencoded or multipart when its content type says so, and as JSON under any other type, as `/go/contact` already does.
  - `toStructure(entries)`: the same rules as the client's, tested with the same vectors.
  - `isNavigation(request): boolean`. True when `Sec-Fetch-Mode` is `navigate`; when that header is absent, true when `Accept` names `text/html`.
  - `acceptsHtml(request): boolean`. True when `Accept` names `text/html`.
  - `seeOther(request, url: string, headers?: Record<string, string>): Response`. 303 with `Location` for a navigation; 204 with `Location` otherwise.
  - `invalid(request, problem: { detail?: string, errors: { detail: string, pointer?: string }[] }, options?: { render?: (problem) => string, headers?: Record<string, string> }): Response`. Always 422. With `render` and a client that accepts HTML: `text/html`, the string `render` returns. Without `render`, for a navigation: a generated page that lists each `detail`, says to go back, and links to the same-origin `Referer` when there is one. Otherwise problem JSON.
  - `refuse(request, status: number, detail: string, headers?: Record<string, string>): Response`. A generated page with that status for a navigation; problem JSON otherwise.
  - `page(status: number, content: { title: string, messages: string[], back?: string | null }, headers?: Record<string, string>): Response`. The generated page that `invalid` and `refuse` use: a complete `text/html; charset=utf-8` document whose `<main>` holds the title as `<h1>` and each message as a paragraph, every text escaped. Endpoints use it to confirm when they have no page to redirect to.

- [ ] **Step 1: Write the failing tests**

```js
// @ts-nocheck -- request fakes
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readForm, toStructure, isNavigation, acceptsHtml, seeOther, invalid, refuse, page } from '../../functions/_lib/go/form.js';

const URL_ = 'https://site.test/save';
const post = (body, type, extra = {}) => new Request(URL_, { method: 'POST', body, headers: { 'content-type': type, ...extra } });
const FORM = 'application/x-www-form-urlencoded';
const plain = (value) => JSON.parse(JSON.stringify(value));

describe('readForm (server rule 1)', () => {
  it('[F-Z1] reads urlencoded, JSON and multipart into one structure', async () => {
    const want = { customer: { email: 'a@example.com' }, tags: ['a', 'b'] };
    const a = await readForm(post('customer%5Bemail%5D=a%40example.com&tags%5B%5D=a&tags%5B%5D=b', FORM));
    const b = await readForm(post(JSON.stringify(want), 'application/json'));
    const data = new FormData();
    data.append('customer[email]', 'a@example.com'); data.append('tags[]', 'a'); data.append('tags[]', 'b');
    const c = await readForm(new Request(URL_, { method: 'POST', body: data }));
    assert.deepEqual([a.encoding, b.encoding, c.encoding], ['urlencoded', 'json', 'multipart']);
    for (const read of [a, b, c]) assert.deepEqual(plain(read.data), want);
  });

  it('[F-Z1] reads the query for GET and DELETE', async () => {
    const read = await readForm(new Request(`${URL_}?id=7`, { method: 'DELETE' }));
    assert.deepEqual([read.method, read.encoding, plain(read.data)], ['DELETE', 'query', { id: '7' }]);
  });

  it('[F-Z1 F-Z5] _method counts on a POST only, and only for put, patch and delete', async () => {
    const put = await readForm(post('_method=PUT&title=T', FORM));
    assert.deepEqual([put.method, plain(put.data)], ['PUT', { title: 'T' }]);
    const last = await readForm(post('_method=put&_method=delete', FORM));
    assert.equal(last.method, 'DELETE');
    const trace = await readForm(post('_method=trace', FORM));
    assert.deepEqual([trace.method, plain(trace.data)], ['POST', { _method: 'trace' }]);
    const get = await readForm(new Request(`${URL_}?_method=delete`));
    assert.deepEqual([get.method, plain(get.data)], ['GET', { _method: 'delete' }]);
  });

  it('a body it cannot use is a 400 or a 413, never an exception', async () => {
    assert.deepEqual(await readForm(post('{', 'application/json')), { ok: false, status: 400, detail: 'The body is not valid JSON.' });
    assert.deepEqual(await readForm(post('[1]', 'application/json')), { ok: false, status: 400, detail: 'The body must be a JSON object.' });
    assert.deepEqual(await readForm(post('<a/>', 'text/xml')), { ok: false, status: 400, detail: 'The body is not valid JSON.' });
    assert.deepEqual(plain((await readForm(post('{"a":"1"}', 'text/plain'))).data), { a: '1' });
    assert.deepEqual(await readForm(post('a='.padEnd(40000, 'x'), FORM), { limit: 32768 }), { ok: false, status: 413, detail: 'The request is larger than 32 KB.' });
    // A declared length that lies: a fake, because Request sets the header itself.
    const lying = { method: 'POST', url: URL_, headers: new Headers({ 'content-type': FORM, 'content-length': '10' }), body: new Response('a='.padEnd(40000, 'x')).body };
    assert.equal((await readForm(lying, { limit: 32768 })).status, 413);
  });

  it('keeps a file and leaves out an empty file input', async () => {
    const data = new FormData();
    data.append('doc', new File(['hi'], 'note.txt', { type: 'text/plain' }));
    data.append('empty', new File([], ''));
    const read = await readForm(new Request(URL_, { method: 'POST', body: data }));
    assert.equal(read.data.doc.name, 'note.txt');
    assert.equal('empty' in read.data, false);
  });

  it('[F-N3 F-N4] names written to hurt it cost nothing', async () => {
    const deep = `a${'[b]'.repeat(40)}`;
    const read = await readForm(post(`a%5B999999999%5D=x&__proto__%5Bpolluted%5D=yes&${encodeURIComponent(deep)}=z`, FORM));
    assert.equal(read.data['a[999999999]'], 'x');
    assert.equal(read.data[deep], 'z');
    assert.equal({}.polluted, undefined);
  });

  for (const vector of JSON.parse(readFileSync('tests/fixtures/form-contract/paths.json', 'utf8'))) {
    it(`[${vector.name.split(' ')[0]}] server: ${vector.name}`, () => {
      assert.deepEqual(plain(toStructure(vector.entries)), vector.expect);
    });
  }
});

describe('answering (server rules 3 and 4)', () => {
  const nav = new Request(URL_, { method: 'POST', headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html,application/xhtml+xml', referer: 'https://site.test/form' } });
  const fetched = new Request(URL_, { method: 'POST', headers: { 'sec-fetch-mode': 'cors', accept: 'text/html, application/problem+json;q=0.9, application/json;q=0.8' } });
  const api = new Request(URL_, { method: 'POST', headers: { 'sec-fetch-mode': 'cors', accept: 'application/json, application/problem+json' } });
  const errors = [{ detail: 'Enter your <name>.', pointer: '#/name' }];

  it('tells a navigation from a fetch, and who accepts HTML', () => {
    assert.deepEqual([nav, fetched, api].map(isNavigation), [true, false, false]);
    assert.deepEqual([nav, fetched, api].map(acceptsHtml), [true, true, false]);
    assert.equal(isNavigation(new Request(URL_, { headers: { accept: 'text/html' } })), true);
  });

  it('[F-Z3] seeOther is 303 for a navigation and 204 with Location for a fetch', () => {
    assert.deepEqual([seeOther(nav, '/done').status, seeOther(nav, '/done').headers.get('location')], [303, '/done']);
    assert.deepEqual([seeOther(fetched, '/done').status, seeOther(fetched, '/done').headers.get('location')], [204, '/done']);
  });

  it('[F-Z4] invalid is 422: a rendered page, a generated page, or problem JSON', async () => {
    const rendered = invalid(fetched, { errors }, { render: () => '<form id="f"></form>' });
    assert.deepEqual([rendered.status, rendered.headers.get('content-type'), await rendered.text()], [422, 'text/html; charset=utf-8', '<form id="f"></form>']);

    const page = invalid(nav, { detail: 'Not saved.', errors });
    const html = await page.text();
    assert.equal(page.status, 422);
    assert.match(html, /Enter your &lt;name&gt;\./);
    assert.match(html, /href="https:\/\/site\.test\/form"/);

    const json = invalid(fetched, { detail: 'Not saved.', errors });
    assert.equal(json.headers.get('content-type'), 'application/problem+json');
    assert.deepEqual((await json.json()).errors, errors);
    assert.equal(invalid(api, { errors }, { render: () => 'x' }).headers.get('content-type'), 'application/problem+json');
  });

  it('refuse is a page for a navigation and problem JSON otherwise; a foreign Referer is not linked', async () => {
    assert.match(await refuse(nav, 503, 'Not set up.').text(), /Not set up\./);
    assert.equal(refuse(api, 503, 'Not set up.').headers.get('content-type'), 'application/problem+json');
    const foreign = new Request(URL_, { method: 'POST', headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html', referer: 'https://evil.test/x' } });
    assert.doesNotMatch(await invalid(foreign, { errors }).text(), /evil\.test/);
  });

  it('page is a complete document with escaped text', async () => {
    const made = page(200, { title: 'Message sent', messages: ['Thank you, <Ada>.'] });
    const html = await made.text();
    assert.deepEqual([made.status, made.headers.get('content-type')], [200, 'text/html; charset=utf-8']);
    assert.match(html, /^<!doctype html>/i);
    assert.match(html, /<main>[\s\S]*<h1>Message sent<\/h1>[\s\S]*Thank you, &lt;Ada&gt;\.[\s\S]*<\/main>/);
  });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test tests/unit/go-form.test.js`
Expected: FAIL, `Cannot find module` for `functions/_lib/go/form.js`.

- [ ] **Step 3: Implement the helper**

Read the body with a byte limit before parsing it: move `readBody` from `functions/_lib/go/contact.js` into this file, returning bytes, and export it (task 23 makes `contact.js` use it). Parse multipart with `new Response(bytes, { headers: { 'content-type': type } }).formData()`. Every text put into a generated page is escaped. The page is a complete document with `lang="en"`, a `<main>`, an `<h1>` ("There is a problem"), the messages as a list, and the sentence "Go back to the form. Your browser keeps what you entered."

- [ ] **Step 4: Run the tests and commit**

Run: `node --test tests/unit/go-form.test.js && npm run typecheck`
Expected: all pass; typecheck exit 0.

```bash
git add functions/_lib/go/form.js tests/unit/go-form.test.js
git commit -m "feat(go): a server helper that reads any form encoding and answers a navigation or a fetch"
```

### Task 7: A test endpoint that follows the contract

**Files:**
- Create: `scripts/test-server-contract.mjs`
- Modify: `scripts/test-server-forms.mjs`, `tests/unit/test-server-forms.test.js`, `tests/support/form-page.js`

**Interfaces:**
- Consumes: `readForm`, `acceptsHtml`, `seeOther`, `invalid` from task 6.
- Produces routes on the test server:
  - `/__form/answer?status=&type=&body=&h.NAME=VALUE` (any method): answers exactly that. Defaults: 200, `text/plain`, an empty body.
  - `/__form/contract/echo?case=ID` (any method): runs `readForm`, remembers `{ method, encoding, data, headers }` under `ID` (a file as `{ "file": name }`, header names in lower case), then answers `seeOther(request, '/__form/landed')` to a client that accepts HTML and the record as JSON to any other.
  - `/__form/contract/received?case=ID`: the record as JSON, or 404.
  - `/__form/contract/invalid?case=ID`: remembers, then answers `invalid(request, { detail: 'Not saved.', errors: [{ detail: 'Enter your name.', pointer: '#/name' }, { detail: 'Enter an email address like name@example.com.', pointer: '#/customer/email' }] })`.
  - `/__form/contract/form`: a page whose `<main>` holds `<form id="profile" action="/__form/contract/rerender" method="post" enctype="multipart/form-data" data-validate data-submit="fetch">` with `<form-field>`s for `name` and `customer[email]`, a file input `doc`, an authored `[data-form-summary]` with `tabindex="-1"`, and a submit button `#go`. No field is `required`: the server does the refusing.
  - `/__form/contract/rerender` (POST): when `name` is empty, `invalid(...)` with `render` returning the same page with the posted values, `data-invalid` on the `name` field, "Enter your name." in its `output.error`, `aria-invalid="true"` on the input, and the summary filled and not hidden. Otherwise `seeOther(request, '/__form/landed')`.
- Produces, from `tests/support/form-page.js`:
  - `loadFormNoScript(browser, body): Promise<{ page, context }>`. A context with `javaScriptEnabled: false`, the fixture served as `loadForm` serves it. The caller closes the context.
  - `received(page, id): Promise<object | null>`. Reads `/__form/contract/received` with `page.request`.
  - `comparable(value)`. Numbers and booleans become strings; a key whose value is `false`, `null` or an empty array is dropped. That is what a urlencoded post cannot say.
  - `answer(parts: Record<string, string>): string`. The address of the `answer` route for those query parts: `` `/__form/answer?${new URLSearchParams(parts)}` ``.
  - `simpleForm(action: string, attrs = ''): string`. The smallest fetch-mode form: `<form id="f" action="${action}" method="post" data-submit="fetch" ${attrs}><label for="t">Title</label><input id="t" name="t" value="T"><button id="go">Send</button></form>`. Playwright does not let one spec import another, so helpers that several specs use live here.
  - `recordRequests` also records requests to `/__form/contract/*` (it already matches `/__form/`).

- [ ] **Step 1: Write the failing tests** in `tests/unit/test-server-forms.test.js`, in the style of the tests there: `answer` returns the status, type, body and header its query names (`status=429&h.retry-after=2`); a urlencoded POST to `echo` and then a GET of `received` round-trips `{ method: 'POST', data: { a: '1' } }`; `rerender` with an empty `name` and `Accept: text/html` answers 422 `text/html` containing `id="profile"` and `Enter your name.`

- [ ] **Step 2: Run to see them fail**

Run: `node --test tests/unit/test-server-forms.test.js`
Expected: the three new tests fail with 404 from the route.

- [ ] **Step 3: Implement the routes and the helpers**

The adapter between Node and the Fetch API reads the whole request body into a buffer, builds a `Request` on `http://localhost` with the same method and headers, and writes the `Response` back.

- [ ] **Step 4: Run and commit**

Run: `node --test tests/unit/test-server-forms.test.js`
Expected: all pass.

```bash
git add scripts/test-server-contract.mjs scripts/test-server-forms.mjs tests/unit/test-server-forms.test.js tests/support/form-page.js
git commit -m "test(forms): a contract endpoint on the test server, and script-off fixtures"
```

### Task 8: A form as JSON

**Files:**
- Modify: `src/lib/form-request.js`
- Create: `tests/components/form-request.spec.js`

**Interfaces:**
- Consumes: `toStructure` from task 5.
- Produces:
  - `formToJSON(form, submitter = null, data = new FormData(form, submitter)): { value: Record<string, unknown>, failed: { control: Element, type: string }[] }`
  - `coerceValue(text: string, type: 'string' | 'number' | 'integer' | 'boolean' | 'json', locale?: string): { ok: true, value: unknown } | { ok: false }`. `number` and `integer`: `''` is `null`. `boolean`: `true`, `1`, `on`, `yes` are true; `false`, `0`, `off`, `no` and `''` are false, in any case. `json`: `''` is `null`.
  - `localeOf(el): string`. The nearest `[lang]`, else `navigator.language`.
  - `listedElements(form): Element[]`. The form's controls, read with the `elements` getter of `HTMLFormElement.prototype`, so a control named `elements` changes nothing.
  - `controlName(el): string`. The `name` property when it is a string, else the attribute.

- [ ] **Step 1: Write the failing tests**

```js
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
  ['dirname entries are included, and a dot in a name is not a path',
    '<input name="c" dirname="c.dir" value="hi">',
    { c: 'hi', 'c.dir': 'ltr' }],
  ['a control named elements, id or action changes nothing',
    '<input name="elements" value="e"><input name="id" value="7"><input name="action" value="a">',
    { elements: 'e', id: '7', action: 'a' }],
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

test('[F-J9] a value that cannot be coerced is reported and kept as text', async ({ page }) => {
  await loadForm(page, '<form id="f"><input name="n" data-value-type="number" value="abc"><input name="i" data-value-type="integer" value="1.5"></form>', '#f');
  expect(await toJSON(page)).toEqual({ value: { n: 'abc', i: '1.5' }, failed: ['n:number', 'i:integer'] });
});

test('the submitter is included', async ({ page }) => {
  await loadForm(page, '<form id="f"><input name="t" value="x"><button id="b" name="intent" value="save">Save</button></form>', '#f');
  expect((await toJSON(page, '#b')).value).toEqual({ t: 'x', intent: 'save' });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-request.spec.js --project=desktop --reporter=line`
Expected: every test fails: `formToJSON is not a function`.

- [ ] **Step 3: Implement `formToJSON`**

Values come from `data`, in this order of names: the controls' names in tree order, then names only `data` has. The controls of a name (not disabled, not buttons) decide the shape by the rules F-J1 to F-J11; a `File` value is left out. `data-value-type` on a control of that name coerces each value; a failure is added to `failed` and the text is kept. The result is built with `toStructure`.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/form-request.spec.js --reporter=line`
Expected: 38 passed (19 tests, two viewports).

```bash
git add src/lib/form-request.js tests/components/form-request.spec.js
git commit -m "feat(form-request): a form as JSON, with types from its controls"
```

### Task 9: The request plan

**Files:**
- Modify: `src/lib/form-request.js`, `tests/components/form-request.spec.js`

**Interfaces:**
- Consumes: `formToJSON`, `listedElements`, `controlName` from task 8.
- Produces:
  - `checkForm(form, submitter = null): { error: string, on: Element } | null`. What can be told from the markup alone: the method, the encoding, `data-response`, every `data-header` name, every `data-value-type` name, and the `_method` values of the controls and the submitter.
  - `planRequest(form, submitter = null): RequestPlan | { error: string, on: Element }`. Builds the form data set once.
  - `RequestPlan`: `{ method: string, url: string, headers: Record<string, string>, body: FormData | URLSearchParams | string | null, enctype: string, response: 'html' | 'json' | 'none', sameOrigin: boolean, hasFiles: boolean, warnings: string[] }`. `method` is upper case. `url` is absolute. `enctype` is `''` when there is no body.
  - `toRequest(plan, init?: RequestInit): Request`.
  - The `Accept` values: `html` is `text/html, application/problem+json;q=0.9, application/json;q=0.8`; `json` and `none` are `application/json, application/problem+json`.
  - The refused header names: `accept`, `accept-charset`, `accept-encoding`, `access-control-request-headers`, `access-control-request-method`, `connection`, `content-length`, `content-type`, `cookie`, `cookie2`, `date`, `dnt`, `expect`, `host`, `keep-alive`, `origin`, `referer`, `set-cookie`, `te`, `trailer`, `transfer-encoding`, `upgrade`, `via`, and any name that starts with `proxy-` or `sec-`. A valid name matches ``/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/``.

- [ ] **Step 1: Write the failing tests**

Add to the spec:

```js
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
  ['[F-M3] method="put" on the form is sent as PUT',
    '<form id="f" action="/x" method="put"><input name="t" value="T"></form>', null,
    { method: 'PUT', body: 't=T' }],
  ['[F-M7] no action: the page itself, whatever <base> says',
    '<base href="/elsewhere/"><form id="f" method="post"><input name="t" value="T"></form>', null,
    { url: expect.stringMatching(/^\/__form-page-/) }],
  ['[F-M7] controls named action, method, id and elements do not change the request',
    '<form id="f" action="/x" method="post"><input name="action" value="/evil"><input name="method" value="get"><input name="id" value="9"><input name="elements" value="e"></form>', null,
    { method: 'POST', url: '/x', body: 'action=%2Fevil&method=get&id=9&elements=e' }],
  ['[F-E2] enctype JSON gives a JSON body',
    '<form id="f" action="/x" method="post" enctype="application/json"><input name="a[b]" value="1"></form>', null,
    { enctype: 'application/json', body: '{"a":{"b":"1"}}', headers: expect.objectContaining({ 'content-type': 'application/json' }) }],
  ['[F-E1] formenctype wins over enctype',
    '<form id="f" action="/x" method="post" enctype="application/json"><input name="a" value="1"><button id="b" formenctype="text/plain">Go</button></form>', '#b',
    { enctype: 'text/plain', body: 'a=1\r\n' }],
  ['[F-H1] a data-header value becomes a header and leaves the body',
    '<form id="f" action="/x" method="post"><input type="hidden" name="csrf_token" value="tok" data-header="X-CSRF-Token"><input name="t" value="T"></form>', null,
    { body: 't=T', headers: expect.objectContaining({ 'X-CSRF-Token': 'tok' }) }],
  ['[F-H2 F-A1] to another origin: no promoted header, no Prefer, the value stays in the body',
    '<form id="f" action="https://other.example/x" method="post" data-response="none"><input type="hidden" name="csrf_token" value="tok" data-header="X-CSRF-Token"></form>', null,
    { sameOrigin: false, body: 'csrf_token=tok', headerNames: 'accept', headers: { accept: 'application/json, application/problem+json' } }],
  ['[F-H4] a data-header control with no name is a header only',
    '<form id="f" action="/x" method="post"><input type="hidden" data-header="X-Requested-With" value="XMLHttpRequest"><input name="t" value="T"></form>', null,
    { body: 't=T', headers: expect.objectContaining({ 'X-Requested-With': 'XMLHttpRequest' }) }],
  ['[F-A1 F-A2] the default Accept, and nothing that names the library',
    '<form id="f" action="/x" method="post"><input name="t" value="T"></form>', null,
    { response: 'html', headerNames: 'accept', headers: { accept: 'text/html, application/problem+json;q=0.9, application/json;q=0.8' } }],
  ['[F-A1] data-response="none" asks for a minimal answer',
    '<form id="f" action="/x" method="post" data-response="none"><input name="t" value="T"></form>', null,
    { response: 'none', headerNames: 'accept,prefer', headers: { accept: 'application/json, application/problem+json', prefer: 'return=minimal' } }],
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
  ['[F-E2] an unknown enctype', '<form id="f" action="/x" method="post" enctype="text/xml"></form>', 'f'],
  ['[F-A1] an unknown data-response', '<form id="f" action="/x" method="post" data-response="xml"></form>', 'f'],
  ['[F-J9] an unknown data-value-type', '<form id="f" action="/x" method="post"><input name="d" data-value-type="date"></form>', 'd'],
  ...['Cookie', 'Host', 'Sec-Fetch-Site', 'Proxy-Authorization', 'X Bad', 'Content-Type', 'Accept'].map((name) => [
    `[F-H3] data-header="${name}" is refused`,
    `<form id="f" action="/x" method="post"><input type="hidden" name="h" value="v" data-header="${name}"></form>`, 'h']),
];

for (const [title, markup, on] of REFUSED) {
  test(title, async ({ page }) => {
    await loadForm(page, markup, '#f');
    const made = await plan(page);
    expect(made.error).toEqual(expect.any(String));
    expect(made.on).toBe(on);
  });
}

test('[F-E3 F-E4] a selected file: multipart for a JSON form, its name for a urlencoded one', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/x" method="post" enctype="application/json"><input name="t" value="T"><input type="file" id="doc" name="doc"></form>`, '#f');
  await page.setInputFiles('#doc', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  expect(await plan(page)).toMatchObject({ enctype: 'multipart/form-data', hasFiles: true, body: [['t', 'T'], ['doc', 'file:note.txt']] });
  await page.evaluate(() => document.getElementById('f').removeAttribute('enctype'));
  expect(await plan(page)).toMatchObject({ enctype: 'application/x-www-form-urlencoded', body: 't=T&doc=note.txt', warnings: [expect.stringContaining('multipart/form-data')] });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-request.spec.js --project=desktop --reporter=line`
Expected: the 28 new tests fail: `planRequest is not a function`.

- [ ] **Step 3: Implement `checkForm`, `planRequest` and `toRequest`**

`planRequest` calls `checkForm` first and then repeats the `_method` check on the data set, because a `formdata` listener can change it. Header names keep the case the author wrote. `toRequest` passes the plan's method, headers and body to `new Request(plan.url, …)`.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/form-request.spec.js --reporter=line`
Expected: 94 passed (47 tests, two viewports).

```bash
git add src/lib/form-request.js tests/components/form-request.spec.js
git commit -m "feat(form-request): method, address, encoding, headers and Accept from a form"
```

### Task 10: Fetch mode sends what the plan says

**Files:**
- Modify: `src/lib/form-coordinator.js` (remove `ENCODINGS`, `requestPlan`, `encodeBody`; change `fetchSubmit` and the submit listener), every fixture and page that relied on the old defaults
- Create: `tests/components/form-contract.spec.js`

**Interfaces:**
- Consumes: `checkForm`, `planRequest`, `toRequest` from task 9; `loadFormNoScript`, `received`, `comparable` from task 7.
- Produces: fetch mode's request is `fetch(toRequest(planRequest(form, submitter)))`. The submit listener calls `checkForm` before `vb:beforesubmit` and `planRequest` after it, so a hidden field added by a `vb:beforesubmit` listener (bot protection does this) is in the request.

- [ ] **Step 1: Write the failing conformance cases**

```js
import { test, expect } from 'playwright/test';
import { loadForm, loadFormNoScript, received, comparable } from '../support/form-page.js';

/**
 * Each case is sent twice: by the browser alone, and by fetch mode. The
 * server must understand the same thing both times (ground rule 5).
 * `form(id)` returns the markup; `id` is unique to one test run.
 */
const echo = (id) => `/__form/contract/echo?case=${id}`;
const CASES = [
  { name: 'm-put', rules: 'F-M2 F-M5 F-Z1',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" data-submit="fetch"><input type="hidden" name="_method" value="put"><input name="title" value="T"><button id="go">Save</button></form>`,
    expect: { method: 'PUT', data: { title: 'T' } } },
  { name: 'm-delete-button', rules: 'F-M4 F-M6 F-Z1',
    form: (id) => `<form id="f" action="/__form/error" method="post" data-submit="fetch"><input type="hidden" name="case" value="${id}"><input name="id" value="7"><button id="go" name="_method" value="delete" formaction="${echo(id)}">Delete</button></form>`,
    expect: { method: 'DELETE', data: { id: '7' } } },
  { name: 'm-get', rules: 'F-M1 F-M6',
    form: (id) => `<form id="f" action="${echo(id)}" data-submit="fetch"><input type="hidden" name="case" value="${id}"><input name="q" value="hello"><button id="go">Search</button></form>`,
    expect: { method: 'GET', data: { q: 'hello' } } },
  { name: 'e-paths', rules: 'F-E1 F-N1',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" data-submit="fetch"><input name="customer[email]" value="a@example.com"><input name="items[0][sku]" value="A-100"><input type="checkbox" name="tags[]" value="a" checked><input type="checkbox" name="tags[]" value="b" checked><button id="go">Send</button></form>`,
    expect: { method: 'POST', data: { customer: { email: 'a@example.com' }, items: [{ sku: 'A-100' }], tags: ['a', 'b'] } } },
  { name: 'e-json', rules: 'F-E2 F-J2 F-J3',
    form: (id) => `<form id="f" action="${echo(id)}" method="post" enctype="application/json" data-submit="fetch"><input name="items[0][qty]" type="number" value="2"><input name="gift" type="checkbox"><input name="note" value="hi"><button id="go">Send</button></form>`,
    expect: { method: 'POST', data: { items: [{ qty: 2 }], gift: false, note: 'hi' } },
    check: (got, mode) => expect(got.encoding).toBe(mode === 'fetch' ? 'json' : 'urlencoded') },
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
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-contract.spec.js --project=desktop --reporter=line`
Expected: every "script off" test passes (the browser and the helper already agree). In fetch mode `m-put`, `m-delete-button` and `e-json` fail with the form-level error and nothing received (step 2 refuses those), `m-get` fails with method `POST`, `h-token` fails because the header is missing, and `a-accept` fails because `Accept` is `*/*`. `e-paths` passes in both modes.

- [ ] **Step 3: Send through the plan**

In the submit listener, replace the `requestPlan` call with `checkForm(form, submitter)`; an error takes the existing path (console error naming `on`, the form-level error, nothing sent). In `fetchSubmit`, after the sending state is set: `planRequest`; an error releases the form and takes the same path; each warning goes to `console.warn`; then `fetch(toRequest(plan))`. The rest of `fetchSubmit` is unchanged in this task.

- [ ] **Step 4: Fix what relied on the old defaults**

Run: `npx playwright test tests/components/form-*.spec.js tests/components/email-newsletter-forms.spec.js tests/components/autosave*.spec.js tests/components/wizard*.spec.js --reporter=line`
A fetch-mode fixture with no `method` that expects a POST gains `method="post"`. An assertion on a multipart body becomes urlencoded unless the fixture says `enctype="multipart/form-data"`. The two step 2 tests that expect `method="put"` and `enctype="application/json"` to be refused are replaced by `method="query"` and `enctype="text/xml"`.

Run: `grep -rn 'window.fetch = ' demos site/src tests`
Every wrapper written for `(url, options)` now receives a `Request`: make it read `input instanceof Request ? input.url : String(input)` and the body from the request. `demos/examples/demos/form-validation-fetch.html` is one.

Run: `grep -rln 'data-submit="fetch"' demos site/src/pages`
Every form found has a `method`.

- [ ] **Step 5: Run and commit**

Run: `npx playwright test tests/components/form-contract.spec.js tests/components/form-*.spec.js tests/components/email-newsletter-forms.spec.js tests/components/autosave*.spec.js --reporter=line`
Expected: all pass.

```bash
git add src/lib/form-coordinator.js tests demos site/src
git commit -m "feat(form)!: fetch mode sends real methods, JSON and promoted headers, and defaults to what the browser sends"
```

### Task 11: The `vb:request` event

**Files:**
- Modify: `src/lib/form-coordinator.js`
- Create: `tests/components/form-events.spec.js`

**Interfaces:**
- Produces: `vb:request`, dispatched on the form, bubbling and cancelable, with `detail: { form, submitter, request }`. After the dispatch the coordinator sends `event.detail.request`.

- [ ] **Step 1: Write the failing tests**

```js
import { test, expect } from 'playwright/test';
import { loadForm, recordRequests, received } from '../support/form-page.js';

const form = (id, extra = '') => `<form id="f" action="/__form/contract/echo?case=${id}" method="post" data-submit="fetch" data-response="json">
  <input name="t" value="T">${extra}<button id="go">Send</button></form>`;
const unique = (testInfo, name) => `${name}-${testInfo.project.name}-${Date.now()}`;

test('[F-V1] vb:request carries the form, the submitter and the Request', async ({ page }, testInfo) => {
  await loadForm(page, form(unique(testInfo, 'v1')));
  const seen = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb:request', (event) => {
    const { form, submitter, request } = /** @type {CustomEvent} */ (event).detail;
    resolve({ form: form.id, submitter: submitter.id, isRequest: request instanceof Request, method: request.method, cancelable: event.cancelable, bubbled: event.currentTarget === document });
  }, { once: true })));
  await page.click('#go');
  expect(await seen).toEqual({ form: 'f', submitter: 'go', isRequest: true, method: 'POST', cancelable: true, bubbled: true });
});

test('[F-V1 F-A2] a listener can add a header, which is how a site opts in to X-Requested-With', async ({ page }, testInfo) => {
  const id = unique(testInfo, 'v1-header');
  await loadForm(page, form(id));
  await page.evaluate(() => document.addEventListener('vb:request', (event) => {
    /** @type {CustomEvent} */ (event).detail.request.headers.set('X-Requested-With', 'XMLHttpRequest');
  }));
  await page.click('#go');
  await expect.poll(() => received(page, id)).not.toBeNull();
  expect((await received(page, id)).headers['x-requested-with']).toBe('XMLHttpRequest');
});

test('[F-V1] a listener can replace the request', async ({ page }, testInfo) => {
  const id = unique(testInfo, 'v1-replace');
  await loadForm(page, form(`${id}-unused`));
  await page.evaluate((target) => document.addEventListener('vb:request', (event) => {
    /** @type {CustomEvent} */ (event).detail.request = new Request(`/__form/contract/echo?case=${target}`, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: '{"replaced":true}',
    });
  }), id);
  await page.click('#go');
  await expect.poll(() => received(page, id)).not.toBeNull();
  expect((await received(page, id)).data).toEqual({ replaced: true });
});

test('[F-V1] cancelling it sends nothing and gives the form back', async ({ page }, testInfo) => {
  await loadForm(page, form(unique(testInfo, 'v1-cancel')));
  const sent = recordRequests(page);
  await page.evaluate(() => document.addEventListener('vb:request', (event) => event.preventDefault(), { once: true }));
  await page.click('#go');
  await page.waitForTimeout(200);
  expect(sent.filter((r) => r.method === 'POST')).toHaveLength(0);
  await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
  await page.click('#go');
  await expect.poll(() => sent.filter((r) => r.method === 'POST').length).toBe(1);
});

for (const [title, setup] of [
  ['a listener that leaves something that is not a Request', () => document.addEventListener('vb:request', (event) => { /** @type {CustomEvent} */ (event).detail.request = 'nope'; })],
  ['a promoted header value the browser refuses', () => { /** @type {HTMLInputElement} */ (document.querySelector('[data-header]')).value = 'line\nbreak'; }],
]) {
  test(`${title}: nothing is sent, the form is released and says so`, async ({ page }, testInfo) => {
    await loadForm(page, form(unique(testInfo, 'v1-bad'), '<input type="hidden" name="h" value="ok" data-header="X-Note">'));
    const sent = recordRequests(page);
    await page.evaluate(setup);
    await page.click('#go');
    await expect(page.locator('#f [data-form-error]')).toBeVisible();
    await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
    expect(sent.filter((r) => r.method === 'POST')).toHaveLength(0);
  });
}
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-events.spec.js --project=desktop --reporter=line`
Expected: 6 failed (no `vb:request` event; the bad header value throws and leaves the form in `data-submitting`).

- [ ] **Step 3: Dispatch the event**

Build the `Request` inside a `try`. Dispatch `vb:request`. When it is cancelled, release the form and stop: no response event follows, because nothing was sent. When `detail.request` is not a `Request`, or building it threw, log the reason, release the form and show the form-level error.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/form-events.spec.js tests/components/form-contract.spec.js --reporter=line`
Expected: all pass.

```bash
git add src/lib/form-coordinator.js tests/components/form-events.spec.js
git commit -m "feat(form): vb:request, the place to add or replace what is sent"
```

### Task 12: `data-value-type` at the gate

**Files:**
- Modify: `src/lib/form-coordinator.js` (`DEFAULTS`, a `checkValueType(control, form)` beside `checkMatch`, the submit listener, `enhanceForm`), `tests/components/form-request.spec.js`

**Interfaces:**
- Consumes: `coerceValue`, `localeOf`, `listedElements` from task 8.
- Produces: `data-message-value-type` (on the control, else the form), default `Enter a valid value.`

- [ ] **Step 1: Write the failing tests**

```js
test('[F-J9] a value that cannot be coerced stops the submission, with a message at the field', async ({ page }) => {
  await loadForm(page, `<form id="f" action="/__form/ok" method="post" enctype="application/json" data-validate data-submit="fetch">
    <form-field><label for="n">Quantity</label><input id="n" name="n" inputmode="numeric" data-value-type="integer" data-message-value-type="Enter a whole number." value="two">
      <output class="error" for="n"></output></form-field>
    <button id="go">Send</button><button id="skip" formnovalidate>Save draft</button></form>`);
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('form-field output.error')).toHaveText('Enter a whole number.');
  expect(sent).toHaveLength(0);

  await page.fill('#n', '2');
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
});
```

(`recordRequests` is imported at the top of the spec with `loadForm`.)

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-request.spec.js -g 'F-J9|urlencoded form too' --project=desktop --reporter=line`
Expected: the first and third fail (a request is sent); the second passes.

- [ ] **Step 3: Check the type where `data-match` is checked**

`checkValueType` sets the control's custom validity to the message when `coerceValue` fails and clears it when it succeeds, exactly as `checkMatch` does, and `enhanceForm` runs it on the control's `input` event. The submit listener runs it for every control with the attribute, unless validation is skipped. A custom element has no custom validity of its own: inside a `<form-field>` the message is set with `setError`, and outside one the value is left for the server.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/form-request.spec.js tests/components/form-validation.spec.js --reporter=line`
Expected: all pass.

```bash
git add src/lib/form-coordinator.js tests/components/form-request.spec.js
git commit -m "feat(form): a value that does not fit its data-value-type stops the submission"
```

### Task 13: Untrusted content cannot carry the new attributes

**Files:**
- Modify: `src/lib/sanitize-html.js` (the list removed in the untrusted profile only), `tests/unit/sanitize-html.test.js`

- [ ] **Step 1: Write the failing test**, with the call shape the tests in that file use: sanitising `<input name="x" data-header="X-CSRF-Token" data-value-type="json" data-normalize="digits" data-note="kept">` in the default profile gives markup with none of the three attributes and with `data-note="kept"`; the fragment profile used by `<include-file>` keeps all four.

- [ ] **Step 2: Run to see it fail**

Run: `node --test tests/unit/sanitize-html.test.js`
Expected: the new test fails: `data-header` is still present.

- [ ] **Step 3: Add `data-header`, `data-value-type` and `data-normalize`** to the attributes the untrusted profile removes, and to the list in the file's header comment.

- [ ] **Step 4: Run and commit**

Run: `node --test tests/unit/sanitize-html.test.js`
Expected: all pass.

```bash
git add src/lib/sanitize-html.js tests/unit/sanitize-html.test.js
git commit -m "fix(sanitize): untrusted content cannot promote a header or set a value type"
```

### Task 14: Export, document and ship Part B

**Files:**
- Modify: `scripts/build-cdn.js`, `package.json`, `scripts/bundle-budget.config.json`, `tests/unit/form-request.test.js`, `site/src/pages/docs/elements/native/form.html`, `admin/reference/syntax.md`, `CHANGELOG.md`

- [ ] **Step 1: Export the module**

Add an esbuild entry that writes `src/lib/form-request.js` to `dist/cdn/form-request.js` as a minified ES module, beside the entry that builds `packs/ambient.resolve.js`. Add `"./form-request": "./dist/cdn/form-request.js"` to `exports` in `package.json`, and `"form-request.js": { "gzip": 6000 }` to the budget file with a dated comment. Add this test:

```js
it('the built module is the same code', async () => {
  const built = await import('../../dist/cdn/form-request.js');
  assert.deepEqual(built.parsePath('items[0][sku]'), ['items', 0, 'sku']);
});
```

Run: `npm run build && node --test tests/unit/form-request.test.js tests/unit/package-exports.test.js && npm run budget`
Expected: all pass. A bundle over its budget is raised, with a dated comment.

- [ ] **Step 2: Write the documentation**

In `form.html`, under "Submit modes (data-submit)", add five subsections, each with the example from the design section named and one sentence that begins "Without JavaScript":

- "What fetch mode sends": the method and encoding the browser would use (section 5.2, "One change to existing behaviour"). A file input needs `enctype="multipart/form-data"`.
- "Methods": the `_method` field and button (section 5.1), and the six rules F-M1 to F-M6 in a sentence each.
- "Sending JSON": `enctype="application/json"`, name paths, the value table and `data-value-type` (section 5.2).
- "Request headers": `data-header`, the header-only field, and that promotion is for the page's own origin (section 5.3).
- "Changing the request": the `vb:request` event, with the site-wide listener from section 5.5.

Link the contract document from the top of that section. In `admin/reference/syntax.md` add `data-header`, `data-value-type` and `data-message-value-type` to the form attribute lines. In `CHANGELOG.md`: under `### Added`, one entry each for methods, JSON, request headers, `vb:request` and the `vanilla-breeze/form-request` export; under `### Changed`, "**Fetch mode sends what the browser would (breaking).** A form with no `method` is sent with GET, and a POST is urlencoded unless `enctype` says otherwise. It used to default to POST and multipart. A form with a file input needs `enctype="multipart/form-data"`." Remove the step 2 entry that says fetch mode refuses `method="put"` and `enctype="application/json"`, and say in its place that an unknown method or encoding is still refused.

- [ ] **Step 3: Ship**

Follow "Shipping a part". Live check: a headless script replaces `fetch` in the page before it loads, submits the published fetch demo, and reads what it was handed: a `Request` whose `content-type` starts with `application/x-www-form-urlencoded`. Before the deployment it is handed an address and a `FormData`. No request leaves the page.

```bash
git add scripts package.json dist/cdn/form-request.js tests/unit/form-request.test.js site/src/pages/docs admin/reference/syntax.md CHANGELOG.md
git commit -m "docs(forms): methods, JSON, request headers and vb:request; export vanilla-breeze/form-request"
bd close rm4gq --reason="Form Next step 3, Part B: docs/plans/2026-12-05-001-feat-form-next-step-3-plan.md"
```

---

# Part C: the response

Start: `bd update v6egt --claim`.

### Task 15: Reading a response

**Files:**
- Modify: `src/lib/form-request.js`, `tests/unit/form-request.test.js`

**Interfaces:**
- Produces:
  - `classify(facts): 'redirect' | 'content' | 'success' | 'invalid' | 'denied' | 'busy' | 'failure'`, where `facts` is `{ status: number, redirected: boolean, html: boolean, json: boolean, location: string | null, retryAfter: string | null, mode: 'html' | 'json' | 'none', sameOrigin: boolean, containsForm: boolean }`. `sameOrigin` is about the final response. The rows, tried in order:
    1. redirected, `mode` is `html`, same origin, HTML, contains the form: `content`
    2. redirected, 2xx, HTML: `redirect`
    3. not redirected, `mode` is `html`, 2xx, `location` is set: `redirect`
    4. `mode` is `html`, same origin, HTML, and (contains the form, or 2xx): `content`
    5. 2xx: `success`
    6. JSON and status 400, 409, 412, 422 or 428: `invalid`
    7. 401 or 403: `denied`
    8. 429, or 503 with `retryAfter` set: `busy`
    9. anything else: `failure`
  - `isHtmlType(contentType: string | null): boolean` (`text/html`, `application/xhtml+xml`) and `isJsonType(contentType): boolean` (`application/json` and any `+json` type).
  - `keyPath(key: string): string`. A bracket name, a dotted name or a JSON Pointer (`#/a/b` or `/a/b`, with `~1`, `~0` and percent escapes decoded) reduced to segments joined by `.`, in lower case, without a trailing empty segment.
  - `readErrors(data: unknown): { fields: { path: string, message: string }[], form: string[] }`. `form` holds, in order: the problem's `detail`; else its `title` when `type` is set and is not `about:blank`; else `message`; then each `errors` entry that has no pointer. A list of messages is joined with a space. Anything that is not text or a number is not a message.
  - `retryDelay(value: string | null, now = Date.now()): number | null`. Milliseconds from a `Retry-After` value in seconds or as an HTTP date; never negative; `null` when there is none or it cannot be read.

- [ ] **Step 1: Write the failing tests**

```js
import { classify, keyPath, readErrors, retryDelay, isHtmlType, isJsonType } from '../../src/lib/form-request.js';

const FACTS = { status: 200, redirected: false, html: false, json: false, location: null, retryAfter: null, mode: 'html', sameOrigin: true, containsForm: false };
const OUTCOMES = [
  ['F-O4', {}, 'success'],
  ['F-O4', { status: 204 }, 'success'],
  ['F-O4', { json: true }, 'success'],
  ['F-O2', { redirected: true, html: true }, 'redirect'],
  ['F-O9', { redirected: true, html: true, containsForm: true }, 'content'],
  ['F-O2', { redirected: true, json: true }, 'success'],
  ['F-O2', { redirected: true, html: true, status: 500 }, 'failure'],
  ['F-O2', { status: 204, location: '/done' }, 'redirect'],
  ['F-O2', { status: 201, location: '/done', mode: 'json' }, 'success'],
  ['F-O3', { html: true }, 'content'],
  ['F-O3', { html: true, status: 422, containsForm: true }, 'content'],
  ['F-O3', { html: true, status: 422 }, 'failure'],
  ['F-O3', { html: true, mode: 'json' }, 'success'],
  ['F-O10', { html: true, containsForm: true, sameOrigin: false }, 'success'],
  ['F-O10', { html: true, status: 422, containsForm: true, sameOrigin: false }, 'failure'],
  ...[400, 409, 412, 422, 428].map((status) => ['F-O5', { status, json: true }, 'invalid']),
  ['F-O5', { status: 422 }, 'failure'],
  ['F-O6', { status: 401, json: true }, 'denied'],
  ['F-O6', { status: 403 }, 'denied'],
  ['F-O7', { status: 429 }, 'busy'],
  ['F-O7', { status: 503, retryAfter: '5' }, 'busy'],
  ['F-O8', { status: 503 }, 'failure'],
  ['F-O8', { status: 413, json: true }, 'failure'],
  ['F-O8', { status: 500 }, 'failure'],
  ['F-O8', { status: 404 }, 'failure'],
];

describe('reading a response', () => {
  for (const [rule, change, outcome] of OUTCOMES) {
    it(`[${rule}] ${JSON.stringify(change)} is ${outcome}`, () => assert.equal(classify({ ...FACTS, ...change }), outcome));
  }

  it('[F-X3] a key in any notation is one path', () => {
    for (const key of ['customer[email]', 'customer.email', 'Customer.Email', '#/customer/email', '/customer/email']) {
      assert.equal(keyPath(key), 'customer.email');
    }
    for (const key of ['items[0][sku]', 'Items[0].Sku', '#/items/0/sku']) assert.equal(keyPath(key), 'items.0.sku');
    assert.equal(keyPath('tags[]'), 'tags');
    assert.equal(keyPath('#/a~1b/c~0d'), 'a/b.c~d');
    assert.equal(keyPath('#/first%20name'), 'first name');
  });

  it('[F-X1 F-X4] problem JSON: pointed errors are fields, the rest is for the form', () => {
    assert.deepEqual(readErrors({
      type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'Not saved.',
      errors: [{ detail: 'Enter your name.', pointer: '#/name' }, { detail: 'Try later.' }, { detail: '  ', pointer: '#/x' }],
    }), { fields: [{ path: 'name', message: 'Enter your name.' }], form: ['Not saved.', 'Try later.'] });
  });

  it('[F-X2] a map of name to a message or a list of messages', () => {
    assert.deepEqual(readErrors({ message: 'The given data was invalid.', errors: { 'Customer.Email': ['Taken.', 'Too long.'], name: 'Required.', n: 3, bad: { a: 1 } } }), {
      fields: [{ path: 'customer.email', message: 'Taken. Too long.' }, { path: 'name', message: 'Required.' }, { path: 'n', message: '3' }],
      form: ['The given data was invalid.'],
    });
  });

  it('[F-X4] a title is shown only when the problem has a type of its own', () => {
    assert.deepEqual(readErrors({ type: 'https://example.com/probs/credit', title: 'You do not have enough credit.' }).form, ['You do not have enough credit.']);
    assert.deepEqual(readErrors({ type: 'about:blank', title: 'Forbidden' }).form, []);
    assert.deepEqual(readErrors({ title: 'Forbidden' }).form, []);
    for (const junk of [null, 'text', 7, [1], { errors: 'no' }]) assert.deepEqual(readErrors(junk), { fields: [], form: [] });
  });

  it('[F-O7] Retry-After in seconds or as a date', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    assert.equal(retryDelay('120', now), 120000);
    assert.equal(retryDelay('0', now), 0);
    assert.equal(retryDelay('Sat, 05 Dec 2026 12:00:30 GMT', now), 30000);
    assert.equal(retryDelay('Sat, 05 Dec 2026 11:00:00 GMT', now), 0);
    assert.equal(retryDelay('soon', now), null);
    assert.equal(retryDelay(null, now), null);
  });

  it('content types', () => {
    assert.deepEqual(['text/html; charset=utf-8', 'application/xhtml+xml', 'text/plain', null].map(isHtmlType), [true, true, false, false]);
    assert.deepEqual(['application/json', 'application/problem+json; charset=utf-8', 'application/json-seq', null].map(isJsonType), [true, true, false, false]);
  });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test tests/unit/form-request.test.js`
Expected: FAIL: `classify` is not exported.

- [ ] **Step 3: Implement the six functions**, then run again.

Run: `node --test tests/unit/form-request.test.js`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src/lib/form-request.js tests/unit/form-request.test.js
git commit -m "feat(form-request): classify a response and read its errors"
```

### Task 16: Outcomes, states and messages

**Files:**
- Modify: `src/lib/form-coordinator.js` (`DEFAULTS`, `showFormError`, `showNetworkError`, `fetchSubmit`), `scripts/test-server-forms.mjs` (a `/__form/stall` route: headers, a few bytes, then nothing), `tests/element-visual/compendium/compendium.json` (`data-error="network"` becomes `data-error="failure"`), `tests/components/form-coordinator-outcomes.spec.js` (the `data-error` values it expects)
- Create: `tests/components/form-response.spec.js`

**Interfaces:**
- Consumes: `classify`, `isHtmlType`, `isJsonType`, `readErrors` from task 15.
- Produces: the order of a fetch-mode submission, which the tasks after this one add to:
  1. Set the sending state: `data-submitting` and `aria-busy="true"` on the form, `aria-disabled` on the submit control.
  2. Build the plan and the `Request`; `vb:request` (task 11).
  3. `fetch`. No response is the outcome `failure`.
  4. Read the whole body as text. Parse it when the type is JSON; a body that does not parse leaves `data` undefined.
  5. `classify`.
  6. Release the form.
  7. `vb:response` (task 19).
  8. Render the outcome.
- Produces the rendering:

  | Outcome | The coordinator |
  | --- | --- |
  | `redirect` | sets `data-success` unless the target is this page, holds the form again, navigates, and gives the form back after ten seconds if the page is still there (step 2). The target is `response.url` after a followed redirect, else `Location` resolved against `response.url` |
  | `content` | task 21. Until then it is shown as `success` |
  | `success` | resets the form for a 205, then shows the success message (step 2) |
  | `invalid` | task 17. Until then: `data-error="invalid"`, the step 2 mapping, and the `data-message-rejected` text when that mapping shows nothing |
  | `denied`, `busy`, `failure` | sets `data-error` to the outcome's name and shows the form-level region |

- Produces the form-level text for an outcome, the first that exists: the server's own lines; the outcome's `data-message-*` attribute on the form; what the author wrote in `[data-form-error]`; the default.

  | Attribute | Used for | Default |
  | --- | --- | --- |
  | `data-message-network` | `failure` | Something went wrong. Please try again. |
  | `data-message-timeout` | `failure` after the time limit | No answer arrived. What you entered is still here. Try again. |
  | `data-message-too-large` | `failure` with 413 and no `detail` | This is too large to send. Remove or shrink an attachment, then try again. |
  | `data-message-denied` | `denied` | This was refused. Sign in again, then try once more. |
  | `data-message-busy` | `busy` | The server is busy. Wait a moment, then try again. |
  | `data-message-rejected` | `invalid` with no message in it | This was not accepted. Check what you entered and try again. |
  | `data-message-sending` | announced after one second | Sending… |

- [ ] **Step 1: Write the failing tests**

```js
import { test, expect } from 'playwright/test';
import { loadForm, recordRequests, answer, simpleForm as FORM } from '../support/form-page.js';

const problem = (status, extra = {}) => ({ status: String(status), type: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', status, ...extra }) });

const SHOWN = [
  ['[F-O6 F-S2] a 401 is denied', { status: '401' }, 'denied', 'This was refused. Sign in again, then try once more.'],
  ['[F-O6] a 403 is denied', { status: '403' }, 'denied', 'This was refused. Sign in again, then try once more.'],
  ['[F-O8 F-S2] a 500 is a failure', { status: '500' }, 'failure', 'Something went wrong. Please try again.'],
  ['[F-O8] a 413 shows the limit the server names', problem(413, { detail: 'The request is larger than 32 KB.' }), 'failure', 'The request is larger than 32 KB.'],
  ['[F-O8] a 413 that names none', { status: '413' }, 'failure', 'This is too large to send. Remove or shrink an attachment, then try again.'],
  ['[F-O5] a 422 with nothing readable in it', { status: '422', type: 'application/json', body: '{not json' }, 'invalid', 'This was not accepted. Check what you entered and try again.'],
];

for (const [title, parts, state, text] of SHOWN) {
  test(title, async ({ page }) => {
    await loadForm(page, FORM(answer(parts)));
    await page.click('#go');
    await expect(page.locator('#f')).toHaveAttribute('data-error', state);
    await expect(page.locator('#f [data-form-error]')).toHaveText(text);
    await expect(page.locator('#f [data-form-error]')).toHaveAttribute('role', 'alert');
    await expect(page.locator('#t')).toHaveValue('T');
    await expect(page.locator('#f')).not.toHaveAttribute('aria-busy', /.*/);
  });
}

test('[F-O4 F-S3] a 204 is a success', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '204' })));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#f [data-form-success]')).toHaveText('Sent. Thank you.');
});

test('[F-O4] a 205 also resets the form', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '205' })));
  await page.fill('#t', 'changed');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#t')).toHaveValue('T');
});

test('[F-O1] no response is a failure', async ({ page }) => {
  await page.route('**/__form/dead', (route) => route.abort());
  await loadForm(page, FORM('/__form/dead'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
});

test('[F-O2] a 2xx with Location: the page goes there with one request', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '204', 'h.location': '/__form/landed' })));
  const sent = recordRequests(page);
  await page.click('#go');
  await page.waitForURL('**/__form/landed');
  expect(sent.filter((r) => r.path === '/__form/landed')).toHaveLength(1);
});

test('[F-O2] with data-response="json" a Location is not followed', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '201', 'h.location': '/__form/landed', type: 'application/json', body: '{"id":7}' }), 'data-response="json"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  expect(page.url()).not.toContain('/__form/landed');
});

test('[F-S1] the form is busy while the request is pending, and not after', async ({ page }) => {
  await loadForm(page, FORM('/__form/slow?ms=1500'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
  await expect(page.locator('#f')).not.toHaveAttribute('aria-busy', /.*/);
});

test('[F-S2] an authoring error is a failure', async ({ page }) => {
  await loadForm(page, FORM('/__form/ok').replace('method="post"', 'method="query"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
});

test('the text for an outcome: the attribute, then what the author wrote, then the default', async ({ page }) => {
  await loadForm(page, FORM(answer({ status: '401' }), 'data-message-denied="Bitte melden Sie sich an."'));
  await page.click('#go');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Bitte melden Sie sich an.');

  await loadForm(page, FORM(answer({ status: '401' })).replace('<label', '<p data-form-error hidden>Das hat nicht geklappt.</p><label'));
  await page.click('#go');
  await expect(page.locator('#f [data-form-error]')).toHaveText('Das hat nicht geklappt.');
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-response.spec.js --project=desktop --reporter=line`
Expected: 12 failed and 2 passed (the 204 success and the `data-response="json"` test, which step 2's code already satisfies). The six `SHOWN` tests fail on `data-error` being `network` or empty.

- [ ] **Step 3: Classify and render**

Rewrite `fetchSubmit` in the order above. `showNetworkError` becomes `showOutcome(form, outcome, { status, data, timedOut })`, which sets `data-error` and picks the text by the rule above. The time limit is task 18: until then `timedOut` is always false.

- [ ] **Step 4: Update what named the old values**

Run: `grep -rn 'data-error' tests/components src site/src/pages/docs demos | grep -v form-response.spec.js`
A test or page that expects `data-error="network"` now expects `failure`; one that expects an empty `data-error` after field errors expects `invalid`. Run `npm run fixtures:generate` after changing the compendium.

- [ ] **Step 5: Run and commit**

Run: `npx playwright test tests/components/form-response.spec.js tests/components/form-coordinator-outcomes.spec.js tests/components/form-contract.spec.js tests/components/form-events.spec.js --reporter=line`
Expected: all pass.

```bash
git add src/lib/form-coordinator.js scripts/test-server-forms.mjs tests
git commit -m "feat(form)!: a response is one of seven outcomes, and data-error names it"
```

### Task 17: Server messages find their fields by path

**Files:**
- Modify: `src/lib/form-coordinator.js` (`mapServerErrors`), `tests/components/form-response.spec.js`

**Interfaces:**
- Consumes: `readErrors`, `keyPath`, `controlName`, `listedElements`.
- Produces: `mapServerErrors(form, read)` takes the result of `readErrors`. A field message goes to the controls whose `keyPath(controlName(control))` equals its path; when none match and the path ends in numbers, the numbers are dropped and it is tried once more. From there the three places of step 2 apply unchanged (the `<form-field>`, a control that can carry a message, the form-level region). Each `read.form` message is a line of the form-level region. `getLabelText` names a checkbox that shares its name with another by its fieldset's legend, as it already does for a radio.

- [ ] **Step 1: Write the failing tests**

```js
const PROFILE = (action) => `<form id="f" action="${action}" method="post" data-validate data-submit="fetch">
  <form-field><label for="name">Name</label><input id="name" name="name"><output class="error" for="name"></output></form-field>
  <form-field><label for="email">Email</label><input id="email" name="customer[email]" value="a@example.com"><output class="error" for="email"></output></form-field>
  <fieldset><legend>Lists</legend>
    <label><input type="checkbox" name="lists[]" value="a"> A</label><label><input type="checkbox" name="lists[]" value="b"> B</label></fieldset>
  <button id="go">Send</button></form>`;

test('[F-X1 F-X3 F-X4] problem JSON: each message at its field, the rest for the form, the status phrase nowhere', async ({ page }) => {
  await loadForm(page, PROFILE(answer({ status: '422', type: 'application/problem+json', body: JSON.stringify({
    type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'Not saved.',
    errors: [
      { detail: 'Enter your name.', pointer: '#/name' },
      { detail: 'That address is taken.', pointer: '#/customer/email' },
      { detail: 'Choose at least one list.', pointer: '#/lists/0' },
      { detail: 'No such account.', pointer: '#/account' },
    ] }) })));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'invalid');
  await expect(page.locator('output[for="name"]')).toHaveText('Enter your name.');
  await expect(page.locator('output[for="email"]')).toHaveText('That address is taken.');
  const region = page.locator('#f [data-form-error]');
  await expect(region).toContainText('Lists: Choose at least one list.');
  await expect(region).toContainText('No such account.');
  await expect(region).toContainText('Not saved.');
  await expect(region).not.toContainText('Unprocessable Content');
  await expect(page.locator('[name="lists[]"]').first()).toHaveAttribute('aria-invalid', 'true');
});

test('[F-X2 F-X3] a map with dotted, capitalised keys and a list of messages', async ({ page }) => {
  await loadForm(page, PROFILE(answer({ status: '400', type: 'application/json', body: JSON.stringify({
    errors: { 'Customer.Email': ['Taken.', 'Too long.'], Name: 'Required.' } }) })));
  await page.click('#go');
  await expect(page.locator('output[for="email"]')).toHaveText('Taken. Too long.');
  await expect(page.locator('output[for="name"]')).toHaveText('Required.');
});

test('[F-X4] a problem with a type of its own shows its title', async ({ page }) => {
  await loadForm(page, PROFILE(answer({ status: '422', type: 'application/problem+json', body: JSON.stringify({
    type: 'https://example.com/probs/credit', title: 'You do not have enough credit.', status: 422 }) })));
  await page.click('#go');
  await expect(page.locator('#f [data-form-error]')).toHaveText('You do not have enough credit.');
  await expect(page.locator('#f [data-form-error]')).toBeFocused();
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-response.spec.js -g 'F-X' --project=desktop --reporter=line`
Expected: 3 failed: the `errors` array is not read, and `Customer.Email` matches no control.

- [ ] **Step 3: Read with `readErrors`, match with `keyPath`**, and remove the stand-in from task 16.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/form-response.spec.js tests/components/form-coordinator-outcomes.spec.js --reporter=line`
Expected: all pass. The step 2 tests for `/__form/invalid` (the map shape, the three places, messages cleared at the next submit) pass unchanged.

```bash
git add src/lib/form-coordinator.js tests/components/form-response.spec.js
git commit -m "feat(form): RFC 9457 errors, matched to fields by path"
```

### Task 18: Busy, the time limit, and saying that it is still sending

**Files:**
- Modify: `src/lib/form-coordinator.js`, `tests/components/form-response.spec.js`

**Interfaces:**
- Consumes: `retryDelay` from task 15; `announce(message)` from `src/lib/announce.js`.
- Produces: `data-timeout` on the form, in milliseconds. Constants `TIMEOUT_MS = 30000`, `BUSY_MAX_MS = 60000`, `SENDING_NOTICE_MS = 1000`. During a `busy` delay the submit control stays `aria-disabled` and a submit is dropped.

- [ ] **Step 1: Write the failing tests**

```js
const posts = (sent) => sent.filter((r) => r.method === 'POST').length;

test('[F-O7] a 429 with Retry-After: the form waits that long, then can be sent again', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM(answer({ status: '429', 'h.retry-after': '2' })));
  const sent = recordRequests(page);
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await expect(page.locator('#f [data-form-error]')).toHaveText('The server is busy. Wait a moment, then try again.');
  await expect(page.locator('#go')).toHaveAttribute('aria-disabled', 'true');
  await page.locator('#t').press('Enter');
  await page.clock.fastForward(1000);
  expect(posts(sent)).toBe(1);
  await page.clock.fastForward(1100);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
  await page.locator('#t').press('Enter');
  await expect.poll(() => posts(sent)).toBe(2);
});

test('[F-O7] a delay of an hour is cut to a minute; no delay means at once', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM(answer({ status: '503', 'h.retry-after': '3600' })));
  await page.click('#go');
  await expect(page.locator('#go')).toHaveAttribute('aria-disabled', 'true');
  await page.clock.fastForward(61000);
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);

  await loadForm(page, FORM(answer({ status: '429' })));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'busy');
  await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled', /.*/);
});

test('[F-L1 F-L2 F-O1] past the time limit: a failure that says no answer arrived, and nothing is lost', async ({ page }) => {
  await loadForm(page, FORM('/__form/hang', 'data-timeout="300"'));
  await page.fill('#t', 'my text');
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#f [data-form-error]')).toHaveText('No answer arrived. What you entered is still here. Try again.');
  await expect(page.locator('#t')).toHaveValue('my text');
  await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
});

test('[F-L1] the default is 30 seconds, 0 means none, and a request with a file has none', async ({ page }) => {
  await page.clock.install();
  await loadForm(page, FORM('/__form/hang'));
  await page.click('#go');
  await page.clock.fastForward(29000);
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
  await page.clock.fastForward(2000);
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');

  await loadForm(page, FORM('/__form/hang', 'data-timeout="0"'));
  await page.click('#go');
  await page.clock.fastForward(120000);
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');

  await loadForm(page, FORM('/__form/hang', 'enctype="multipart/form-data"').replace('<button', '<input type="file" id="doc" name="doc" aria-label="File"><button'));
  await page.setInputFiles('#doc', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await page.click('#go');
  await page.clock.fastForward(120000);
  await expect(page.locator('#f')).toHaveAttribute('data-submitting', '');
});

test('the limit passes while the body is still arriving: one failure, and nothing is rendered late', async ({ page }) => {
  await loadForm(page, FORM('/__form/stall', 'data-timeout="300"'));
  await page.click('#go');
  await expect(page.locator('#f')).toHaveAttribute('data-error', 'failure');
  await page.waitForTimeout(500);
  await expect(page.locator('#f')).not.toHaveAttribute('data-success', /.*/);
  await expect(page.locator('#f [data-form-error]')).toHaveText('No answer arrived. What you entered is still here. Try again.');
});

test('[F-S1] a request that takes more than a second is announced as in progress', async ({ page }) => {
  await loadForm(page, FORM('/__form/slow?ms=1800', 'data-message-sending="Wird gesendet"'));
  await page.click('#go');
  await expect(page.locator('[aria-live]', { hasText: 'Wird gesendet' })).toHaveCount(1);
  await expect(page.locator('#f')).toHaveAttribute('data-success', '');
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-response.spec.js -g 'F-O7|F-L1|limit passes|F-S1\] a request that takes' --project=desktop --reporter=line`
Expected: 6 failed.

- [ ] **Step 3: Implement**

One `AbortController` covers the request and the reading of its body. The limit is `data-timeout` when it is a number that is not negative, else the default; a plan with files has none. A timer started with the request announces `data-message-sending` after one second if the request is still pending. For `busy`, remember until when the form waits; the submit listener drops a submit before that time, and a timer removes `aria-disabled` when it has passed.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/form-response.spec.js --reporter=line`
Expected: all pass.

```bash
git add src/lib/form-coordinator.js tests/components/form-response.spec.js
git commit -m "feat(form): a time limit, a busy delay, and an announcement while a request is slow"
```

### Task 19: The `vb:response` event

**Files:**
- Modify: `src/lib/form-coordinator.js`, `tests/components/form-events.spec.js`

**Interfaces:**
- Produces: `vb:response`, dispatched on the form, bubbling and cancelable, with `detail: { form, submitter, request, response, outcome, text, data }`. It fires once for every request that was sent, after the form is released. `response` is `null`, and `text` is `''`, when no response arrived.

- [ ] **Step 1: Write the failing tests**

```js
/** Resolve with a summary of the next vb:response. With `cancel`, the listener cancels the event. */
const nextResponse = (page, cancel = false) => page.evaluate((stop) => new Promise((resolve) => {
  document.addEventListener('vb:response', (event) => {
    const d = /** @type {CustomEvent} */ (event).detail;
    if (stop) event.preventDefault();
    resolve({ outcome: d.outcome, status: d.response?.status ?? null, text: d.text, data: d.data ?? null,
      submitter: d.submitter?.id ?? null, isRequest: d.request instanceof Request, released: !d.form.hasAttribute('data-submitting') });
  }, { once: true });
}), cancel);
// `answer` and `simpleForm` join the imports from ../support/form-page.js.
const plainForm = simpleForm;

test('[F-V2] vb:response carries the outcome, the response and its body, after the form is released', async ({ page }) => {
  await loadForm(page, plainForm(answer({ status: '200', type: 'application/json', body: '{"id":7}' }), 'data-response="json"'));
  const seen = nextResponse(page);
  await page.click('#go');
  expect(await seen).toEqual({ outcome: 'success', status: 200, text: '{"id":7}', data: { id: 7 }, submitter: 'go', isRequest: true, released: true });
});

test('[F-V2] it fires with no response when the request fails or runs out of time', async ({ page }) => {
  await page.route('**/__form/dead', (route) => route.abort());
  await loadForm(page, plainForm('/__form/dead'));
  let seen = nextResponse(page);
  await page.click('#go');
  expect(await seen).toMatchObject({ outcome: 'failure', status: null, text: '', released: true });

  await loadForm(page, plainForm('/__form/stall', 'data-timeout="300"'));
  const count = page.evaluate(() => new Promise((resolve) => {
    let n = 0;
    document.addEventListener('vb:response', () => { n += 1; });
    setTimeout(() => resolve(n), 1200);
  }));
  await page.click('#go');
  expect(await count).toBe(1);
});

test('[F-V2] cancelling it means the listener rendered: the coordinator shows nothing', async ({ page }) => {
  await loadForm(page, plainForm('/__form/ok'));
  const seen = nextResponse(page, true);
  await page.click('#go');
  expect((await seen).outcome).toBe('success');
  await page.waitForTimeout(200);
  await expect(page.locator('#f')).not.toHaveAttribute('data-success', /.*/);
  await expect(page.locator('#f [data-form-success]')).toHaveCount(0);
});

test('[F-V2] cancelling a redirect keeps the page where it is, with a usable form', async ({ page }) => {
  await loadForm(page, plainForm('/__form/redirect'));
  const seen = nextResponse(page, true);
  await page.click('#go');
  expect((await seen).outcome).toBe('redirect');
  await page.waitForTimeout(300);
  expect(page.url()).not.toContain('/__form/landed');
  await expect(page.locator('#f')).not.toHaveAttribute('data-submitting', /.*/);
});

test('[F-V1 F-V2] a submission that vb:request stopped has no vb:response', async ({ page }) => {
  await loadForm(page, plainForm('/__form/ok'));
  const fired = page.evaluate(() => new Promise((resolve) => {
    let n = 0;
    document.addEventListener('vb:response', () => { n += 1; });
    document.addEventListener('vb:request', (event) => event.preventDefault(), { once: true });
    setTimeout(() => resolve(n), 400);
  }));
  await page.click('#go');
  expect(await fired).toBe(0);
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-events.spec.js -g 'F-V2' --project=desktop --reporter=line --timeout=8000`
Expected: 4 failed (the event never fires, so the test runs out of time or counts 0) and 1 passed (the last: no event after a stopped request is already true).

- [ ] **Step 3: Dispatch the event** between releasing the form and rendering, and render only when it was not cancelled. For a `redirect` that was not cancelled, the form is held again until the page is left.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/form-events.spec.js tests/components/form-response.spec.js tests/components/form-coordinator-outcomes.spec.js --reporter=line`
Expected: all pass, including step 2's tests that a second submit during a redirect is not sent.

```bash
git add src/lib/form-coordinator.js tests/components/form-events.spec.js
git commit -m "feat(form): vb:response, the place to take over rendering"
```

### Task 20: A message the server rendered (V10)

**Files:**
- Modify: `src/web-components/form-field/logic.js` (`setup`, a new `error` getter), `src/lib/form-coordinator.js` (the submit listener)
- Create: `tests/components/form-field-server-error.spec.js`

**Interfaces:**
- Produces: `FormField.prototype.error: string`, the message the field holds from `setError()` or from server-rendered markup, `''` when it holds none. A field that is first set up with `data-invalid` and text in its error output holds that text exactly as if `setError(text)` had been called, and does not adopt it as its fallback message.

- [ ] **Step 1: Write the failing tests**

```js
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

test('[F-K1] a field the server rendered as invalid shows the server message and holds it', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  await expect(page.locator('#email-error')).toHaveText('That address is already registered.');
  await expect(field(page, 'email')).toHaveAttribute('data-invalid', '');
  await expect(page.locator('#email')).toHaveAttribute('aria-invalid', 'true');
  expect(await field(page, 'email').evaluate((el) => /** @type {any} */ (el).error)).toBe('That address is already registered.');
  await expect(page.locator('output[for="name"]')).toHaveText('');
});

test('[F-K1] it stays when the user only passes through, and goes when they edit', async ({ page }) => {
  await loadForm(page, RENDERED, 'form-field[data-upgraded]');
  await page.focus('#email');
  await page.focus('#name');
  await expect(page.locator('#email-error')).toHaveText('That address is already registered.');
  await page.locator('#email').pressSequentially('x');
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
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-field-server-error.spec.js --project=desktop --reporter=line`
Expected: the first fails on `error` being undefined, the second on the message vanishing when focus leaves the field, the third on the old message being shown again. The fourth passes.

- [ ] **Step 3: Implement**

In `setup`, when the field has `data-invalid` and its error output has text the first time through: do not capture that text as the authored fallback, and hold it as `setError` would. In the coordinator's submit listener, where the last attempt's messages are taken back, also call `clearError()` on every form-field whose `error` is not empty.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/form-field-server-error.spec.js tests/components/form-validation.spec.js tests/components/f-validity-surface.spec.js --reporter=line`
Expected: all pass.

```bash
git add src/web-components/form-field/logic.js src/lib/form-coordinator.js tests/components/form-field-server-error.spec.js
git commit -m "fix(form-field): a message the server rendered is shown once, not kept as the fallback"
```

### Task 21: The form re-renders itself (V4)

**Files:**
- Modify: `src/lib/form-coordinator.js`, `tests/components/form-coordinator-outcomes.spec.js` (the step 2 test of a redirect back to the form's own page)
- Create: `tests/components/form-rerender.spec.js`

**Interfaces:**
- Consumes: the `content` outcome from task 15; `/__form/contract/form` and `/__form/contract/rerender` from task 7; `FormField.error` from task 20.
- Produces: `replaceForm(form, doc, ok)`. `doc` is the response parsed with `DOMParser`. It is parsed only when `data-response` is `html`, the final response is from the page's own origin and its type is HTML; `containsForm` is then whether `doc` has an element whose `id` is the form's `id` attribute.

- [ ] **Step 1: Write the failing tests**

```js
import { test, expect } from 'playwright/test';
import { loadForm, serveSource, recordRequests, answer, simpleForm as FORM } from '../support/form-page.js';

const html = (body, status = '200') => answer({ status, type: 'text/html; charset=utf-8', body });

test('[F-O3 F-R1 F-R5 F-K1] an invalid post is re-rendered in place, with focus on the summary', async ({ page }) => {
  await serveSource(page);
  await page.goto('/__form/contract/form');
  await page.waitForSelector('#profile[data-vb-enhanced]');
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

test('[F-R6] a selected file survives the re-render', async ({ page }) => {
  await serveSource(page);
  await page.goto('/__form/contract/form');
  await page.waitForSelector('#profile[data-vb-enhanced]');
  await page.setInputFiles('#profile [name="doc"]', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await page.click('#go');
  await expect(page.locator('#profile output.error').first()).toHaveText('Enter your name.');
  expect(await page.locator('#profile [name="doc"]').evaluate((el) => /** @type {HTMLInputElement} */ (el).files?.[0]?.name)).toBe('note.txt');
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

test('[F-R4] scripts in the response do not run', async ({ page }) => {
  await loadForm(page, FORM(html('<p id="msg">ok</p><script>window.ran = true</script>')));
  await page.click('#go');
  await expect(page.locator('#msg')).toBeVisible();
  expect(await page.evaluate(() => /** @type {any} */ (window).ran)).toBeUndefined();
  await expect(page.locator('main script')).toHaveCount(0);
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
  await serveSource(page);
  await page.goto('/__form/contract/form');
  await page.waitForSelector('#profile[data-vb-enhanced]');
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
```

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/form-rerender.spec.js --project=desktop --reporter=line`
Expected: 12 failed: an HTML response is shown as a success or a failure, and nothing is replaced.

- [ ] **Step 3: Implement `replaceForm`**

1. When the status is 2xx and the response was not reached by a redirect, set `data-success` on the form that is about to go, so draft autosave clears. A page reached by a redirect may be the server's answer to an invalid post, so its draft stays (step 2's rule).
2. The new nodes are the element with the form's `id`; else the children of the response's `<main>`; else the children of its `<body>`.
3. Remove every `script` element from them, and import them into the page with `document.importNode`.
4. For each file input of the old form that has files, give them to the file input of the same name among the new nodes.
5. Replace the form with the new nodes.
6. Move focus by F-R5, giving the target `tabindex="-1"` when it cannot take focus.

The observer that already enhances added forms enhances the new one. Remove the stand-in from task 16.

- [ ] **Step 4: Bring the step 2 test up to date**

In `form-coordinator-outcomes.spec.js`, "a redirect back to the form's own page is not taken as acceptance" used a form with an `id`, which is now re-rendered in place. Give that test a form without an `id`, where the page still navigates and the draft still survives, and leave the rest of it as it is.

- [ ] **Step 5: Run and commit**

Run: `npx playwright test tests/components/form-rerender.spec.js tests/components/form-coordinator-outcomes.spec.js tests/components/form-response.spec.js tests/components/autosave-submit.spec.js --reporter=line`
Expected: all pass.

```bash
git add src/lib/form-coordinator.js tests/components/form-rerender.spec.js tests/components/form-coordinator-outcomes.spec.js
git commit -m "feat(form): an HTML response re-renders the form in place"
```

### Task 22: The same end with and without script; document and ship Part C

**Files:**
- Modify: `tests/components/form-contract.spec.js`, `site/src/pages/docs/elements/native/form.html`, `admin/reference/syntax.md`, `CHANGELOG.md`, `.claude/skills/validation/SKILL.md` (its `{ "error": { "code", "message", "details" } }` response shape is replaced by the problem JSON example of the contract, with a link to it: decision 4), `docs/plans/form-next-design.md` (one line under the title: "The contract in force is `admin/specs/form-submission-v1.md`. Where the two differ, that document is right.")

- [ ] **Step 1: Write the outcome cases**

```js
const OUTCOME_FORM = (action) => `<form id="f" action="${action}" method="post" data-validate data-submit="fetch">
  <form-field><label for="name">Name</label><input id="name" name="name"><output class="error" for="name"></output></form-field>
  <input name="customer[email]" aria-label="Email" value="not-an-address"><button id="go">Send</button></form>`;

for (const mode of ['script off', 'fetch']) {
  const open = async (browser, page, body) => {
    if (mode === 'fetch') { await loadForm(page, body); return { target: page, close: async () => {} }; }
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
    await context?.close();
  });
}
```

(`serveSource` joins the imports at the top of the spec.)

- [ ] **Step 2: Run them**

Run: `npx playwright test tests/components/form-contract.spec.js --reporter=line`
Expected: all pass. These cases are written after the code they cover, so prove each one: make `seeOther` answer 200 with no `Location`, make `invalid` drop its `errors`, and make `replaceForm` return at once, one at a time, and see the matching fetch-mode test fail. Restore the file after each.

- [ ] **Step 3: Write the documentation**

In `form.html`, replace "Fetch results" with: the outcome table of the contract; `data-response`; the two error formats and how a key finds its field, with the problem JSON example; the states (`data-submitting`, `aria-busy`, `data-success`, and `data-error` with its four values); `data-timeout`, with the two cautions of section 5.5 (a server that must not act twice reads an `Idempotency-Key`; a response meant as a download stays on `data-submit="native"`); the message table of task 16; "When the server answers with HTML" (the three rules of section 5.4, the error markup a server renders, what happens to focus and to selected files); and the `vb:response` event. Each part has its sentence that begins "Without JavaScript". In `admin/reference/syntax.md` add `data-response`, `data-timeout` and the seven `data-message-*` attributes. In `CHANGELOG.md`: `### Added` for outcomes, the re-render, `vb:response`, `data-response`, `data-timeout`; `### Changed` (breaking) "**`data-error` names the outcome.** It is `invalid`, `denied`, `busy` or `failure`; it used to be empty for field errors and `network` for everything else." and "**An HTML answer to a fetch submission replaces the form.** It used to count as a success and show `[data-form-success]`. A server that answers with JSON, 204 or a redirect is unaffected; set `data-response=\"json\"` to keep HTML from being rendered."; `### Fixed` for V4 and V10.

- [ ] **Step 4: Ship**

Follow "Shipping a part", with `npm run test:elements`. Live check: the script replaces `fetch` in the published fetch demo to answer `401`, and the form then has `data-error="denied"` (it is `network` before the deployment).

```bash
git add tests/components/form-contract.spec.js site/src/pages/docs admin/reference/syntax.md CHANGELOG.md docs/plans/form-next-design.md
git commit -m "docs(forms): outcomes, the re-render, the time limit and vb:response"
bd close v6egt --reason="Form Next step 3, Part C: docs/plans/2026-12-05-001-feat-form-next-step-3-plan.md"
```

---

# Part D: the library's own forms follow the contract

Start: `bd update bv9q9 --claim`.

### Task 23: `/go/contact` takes an ordinary form post

**Files:**
- Modify: `functions/_lib/go/contact.js` (`submitContact`; its own `readBody` and `parseJson` go), `tests/unit/go-contact.test.js`, `wrangler.toml` (a comment that names `CONTACT_DONE_URL`)

**Interfaces:**
- Consumes: `readForm`, `acceptsHtml`, `seeOther`, `invalid`, `refuse`, `page` from task 6.
- Produces: `env.CONTACT_DONE_URL`, a path on this site: it starts with `/` and not with `//`. Any other value is ignored, with one console error. The answers of `POST /go/contact`:

  | Case | A client that accepts HTML | Any other client |
  | --- | --- | --- |
  | sent | `seeOther(request, CONTACT_DONE_URL)`; with none set, `page(200, { title: 'Message sent', messages: ['Thank you. We have your message.'] })` | 202 `{ status: 'queued', id }`, as now |
  | invalid | `invalid(request, { detail: 'The message was not sent.', errors })` | the same call: problem JSON |
  | from another site, closed, too large, not readable, not deliverable | `refuse(request, status, detail)` | the same call: problem JSON |

- [ ] **Step 1: Write the failing tests**

```js
describe('/go/contact takes a form post [F-Z1 F-Z3 F-Z4]', () => {
  const makeEnv = (extra = {}) => {
    const store = new Map();
    return { store, VB_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } },
      CONTACT_TO: 'owner@site.test', GO_EMAIL_RECORD_ONLY: '1', ...extra };
  };
  const NAVIGATION = { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate', accept: 'text/html,application/xhtml+xml' };
  const FETCH_HTML = { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', accept: 'text/html, application/problem+json;q=0.9, application/json;q=0.8' };
  const VALID = { name: 'Ada', email: 'ada@example.com', message: 'Hi', to: 'victim@example.com' };
  const post = (fields, headers) => new Request('https://site.test/go/contact', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields).toString() });
  const recipients = (env) => [...env.store.values()].map((v) => JSON.parse(v).to);

  it('a navigation is redirected to the page the server names, and the mail goes to the configured inbox', async () => {
    const env = makeEnv({ CONTACT_DONE_URL: '/contact/thanks/' });
    const res = await submitContact(post(VALID, NAVIGATION), env);
    assert.deepEqual([res.status, res.headers.get('location')], [303, '/contact/thanks/']);
    assert.deepEqual(recipients(env), ['owner@site.test']);
  });

  it('a fetch that accepts HTML gets 204 with the same Location', async () => {
    const res = await submitContact(post(VALID, FETCH_HTML), makeEnv({ CONTACT_DONE_URL: '/contact/thanks/' }));
    assert.deepEqual([res.status, res.headers.get('location')], [204, '/contact/thanks/']);
  });

  for (const done of [undefined, 'https://evil.test/', '//evil.test/x', 'thanks']) {
    it(`with CONTACT_DONE_URL ${JSON.stringify(done)} it confirms on a page of its own`, async () => {
      const res = await submitContact(post(VALID, NAVIGATION), makeEnv(done === undefined ? {} : { CONTACT_DONE_URL: done }));
      assert.deepEqual([res.status, res.headers.get('location')], [200, null]);
      assert.match(await res.text(), /<h1>Message sent<\/h1>/);
    });
  }

  it('reads multipart too', async () => {
    const body = new FormData();
    for (const [k, v] of Object.entries(VALID)) body.append(k, v);
    const res = await submitContact(new Request('https://site.test/go/contact', { method: 'POST', headers: NAVIGATION, body }), makeEnv());
    assert.equal(res.status, 200);
  });

  it('a JSON client gets what it got before', async () => {
    const res = await submitContact(new Request('https://site.test/go/contact', {
      method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(VALID) }), makeEnv());
    assert.equal(res.status, 202);
    assert.equal((await res.json()).status, 'queued');
  });

  it('an invalid navigation gets a page that lists the errors; an invalid fetch gets problem JSON', async () => {
    const env = makeEnv();
    const page = await submitContact(post({ ...VALID, name: '' }, NAVIGATION), env);
    assert.deepEqual([page.status, page.headers.get('content-type')], [422, 'text/html; charset=utf-8']);
    assert.match(await page.text(), /Enter your name\./);
    const json = await submitContact(post({ ...VALID, name: '' }, FETCH_HTML), env);
    assert.equal(json.headers.get('content-type'), 'application/problem+json');
    assert.equal((await json.json()).errors[0].pointer, '#/name');
    assert.equal(env.store.size, 0);
  });

  it('a navigation that is refused is told so on a page', async () => {
    const closed = await submitContact(post(VALID, NAVIGATION), makeEnv({ CONTACT_TO: '' }));
    assert.equal(closed.status, 503);
    assert.match(await closed.text(), /The contact form is not set up on this site\./);
    const foreign = await submitContact(post(VALID, { ...NAVIGATION, 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), makeEnv());
    assert.deepEqual([foreign.status, foreign.headers.get('content-type')], [403, 'text/html; charset=utf-8']);
  });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test tests/unit/go-contact.test.js`
Expected: the new tests fail with 400 "The body must be a JSON object." where a form was posted; the JSON client test passes.

- [ ] **Step 3: Read with `readForm`, answer with the helper**

Keep the order of checks as it is: the cross-site check, then "closed", then the body, then the fields, then the send. Every existing test in the file passes unchanged.

- [ ] **Step 4: Run and commit**

Run: `node --test tests/unit/go-contact.test.js tests/unit/go-email.test.js tests/unit/go-guard.test.js && npm run typecheck`
Expected: all pass; typecheck exit 0.

```bash
git add functions/_lib/go/contact.js tests/unit/go-contact.test.js wrangler.toml
git commit -m "feat(go): /go/contact takes an ordinary form post and answers a navigation with a page"
```

### Task 24: Newsletter and notify behind the cross-site check

**Files:**
- Modify: `functions/_lib/go/newsletter.js`, `functions/_lib/go/notify.js`, `functions/go/newsletter/{subscribe,unsubscribe,preferences}.js`, `functions/go/notify/messages/[id].js`, `functions/go/notify/subscribe/index.js`, `functions/go/notify/subscribe/[id].js`, `tests/unit/go-notify.test.js`, `wrangler.toml`
- Create: `tests/unit/go-newsletter.test.js`

**Interfaces:**
- Consumes: `guard`, `preflight` from `guard.js`; `problem`; `readForm`, `acceptsHtml`, `seeOther`, `invalid`, `refuse`, `page`; `isAddress` from `email.js`.
- Produces:
  - `POST /go/newsletter/subscribe` and `/unsubscribe` read any encoding. `lists` may be a list, one value, or absent. They answer a client that accepts HTML with `seeOther(request, NEWSLETTER_DONE_URL)`, or, with none set, a page titled "You are subscribed" or "You are unsubscribed"; and any other client with the JSON they return now. Errors are 422 problems: `#/email` "Enter an email address like name@example.com." and `#/lists` "Choose at least one list."
  - `env.NEWSLETTER_DONE_URL`, with the same rule as `CONTACT_DONE_URL`.
  - No response under `/go/newsletter` carries `Access-Control-Allow-Origin: *`. A listed origin gets its own name, from `guard`.
  - The three unsafe notify routes (PATCH a message, POST and DELETE a subscription) answer a request from another site with 403 in the `/go` envelope, code `forbidden`, and their responses no longer carry the wildcard header. The notify GETs and `/go/feed` are unchanged.

- [ ] **Step 1: Write the failing tests**

```js
// @ts-nocheck -- fake KV
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { subscribe, unsubscribe, preferences } from '../../functions/_lib/go/newsletter.js';

const makeEnv = (extra = {}) => {
  const store = new Map();
  return { store, VB_KV: { async get(k, type) { const v = store.get(k) ?? null; return v && type === 'json' ? JSON.parse(v) : v; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } }, ...extra };
};
const SAME = { 'sec-fetch-site': 'same-origin' };
const NAVIGATION = { ...SAME, 'sec-fetch-mode': 'navigate', accept: 'text/html' };
const url = (path) => `https://site.test/go/newsletter/${path}`;
const json = (path, body, headers = SAME) => new Request(url(path), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body: JSON.stringify(body) });
const form = (path, body, headers = NAVIGATION) => new Request(url(path), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body });
const saved = (env) => JSON.parse(env.store.get('newsletter:ada@example.com') ?? '[]');

describe('/go/newsletter', () => {
  it('[F-Z2] a post from another site is refused and stores nothing', async () => {
    const env = makeEnv();
    const res = await subscribe(json('subscribe', { email: 'ada@example.com', lists: ['weekly-digest'] }, { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), env);
    assert.equal(res.status, 403);
    assert.equal(env.store.size, 0);
  });

  it('a JSON client is answered as before, without the wildcard header', async () => {
    const env = makeEnv();
    const res = await subscribe(json('subscribe', { email: 'ada@example.com', lists: ['weekly-digest'] }), env);
    assert.deepEqual([res.status, await res.json()], [201, { status: 'subscribed', lists: ['weekly-digest'] }]);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });

  it('[F-Z1 F-Z3] a form post with repeated lists, one list, and a done page', async () => {
    const env = makeEnv({ NEWSLETTER_DONE_URL: '/newsletter/thanks/' });
    const res = await subscribe(form('subscribe', 'email=ada%40example.com&lists=weekly-digest&lists=release-notes'), env);
    assert.deepEqual([res.status, res.headers.get('location')], [303, '/newsletter/thanks/']);
    assert.deepEqual(saved(env), ['weekly-digest', 'release-notes']);

    const off = await unsubscribe(form('unsubscribe', 'email=ada%40example.com&lists=weekly-digest'), makeEnvFrom(env));
    assert.equal(off.status, 200);
    assert.match(await off.text(), /<h1>You are unsubscribed<\/h1>/);
  });

  it('[F-Z4] a bad address and no list are 422 problems that name the field', async () => {
    const bad = await subscribe(json('subscribe', { email: 'nope', lists: ['weekly-digest'] }), makeEnv());
    assert.deepEqual([bad.status, (await bad.json()).errors], [422, [{ detail: 'Enter an email address like name@example.com.', pointer: '#/email' }]]);
    const none = await subscribe(json('subscribe', { email: 'ada@example.com' }), makeEnv());
    assert.deepEqual((await none.json()).errors, [{ detail: 'Choose at least one list.', pointer: '#/lists' }]);
  });

  it('preferences are not readable from every origin', async () => {
    const res = await preferences(new Request(`${url('preferences')}?email=ada@example.com`), makeEnv());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });
});

/** The same store, with no done page set. */
function makeEnvFrom(env) {
  return { ...env, NEWSLETTER_DONE_URL: undefined };
}
```

In `tests/unit/go-notify.test.js`, in the style of that file: `patchMessage`, `createSubscription` and `deleteSubscription` answer 403 to a request with `sec-fetch-site: cross-site` and change nothing; the same calls with `sec-fetch-site: same-origin` work as before and carry no `access-control-allow-origin`; `listMessages` still carries `*`. Title one of them `[F-Z2]`.

- [ ] **Step 2: Run to see them fail**

Run: `node --test tests/unit/go-newsletter.test.js tests/unit/go-notify.test.js`
Expected: the cross-site tests fail with 201 or 200; the form post fails with 400; the header tests fail on `*`.

- [ ] **Step 3: Implement**

In the newsletter route files, `onRequestOptions` becomes `({ request, env }) => preflight(request, env, 'POST, OPTIONS')` for the two POST routes and `'GET, OPTIONS'` for preferences. In the notify route files that have an unsafe method, `onRequestOptions` uses `preflight` with that route's methods. `json` and `err` are called with `{ cors: false }` and the headers `guard` returned.

- [ ] **Step 4: Run and commit**

Run: `node --test tests/unit/go-newsletter.test.js tests/unit/go-notify.test.js && npm run typecheck`
Expected: all pass.

```bash
git add functions tests/unit/go-newsletter.test.js tests/unit/go-notify.test.js wrangler.toml
git commit -m "feat(go)!: newsletter takes form posts and answers with problem JSON; unsafe routes refuse other sites"
```

### Task 25: The starter kits

**Files:**
- Modify: `admin/reference-implementations/cloudflare/src/*.js`, `admin/reference-implementations/express/src/*.js`, `admin/reference-implementations/dev-stub/server.mjs`, the three `README.md` files, `tests/unit/go-reference.test.js`
- Create: `admin/reference-implementations/cloudflare/src/form.js`, `admin/reference-implementations/express/src/form.js`

**Interfaces:**
- Consumes: the live modules of tasks 6, 23 and 24.
- Produces: in each kit, `/go/contact` and the two newsletter POST routes take urlencoded, multipart and JSON, answer a navigation with a redirect or a page, and refuse an unsafe request from another site on newsletter and notify.

- [ ] **Step 1: Write the failing tests** in `tests/unit/go-reference.test.js`:

- Cloudflare kit: add `form.js`, `newsletter.js` and `notify.js` to the list of files that must be the live module, unchanged.
- For each kit (the Express tests keep their skip when its dependencies are not installed): a urlencoded post to `/go/contact` with `sec-fetch-mode: navigate` and `accept: text/html` answers 200 or 303, never 400, and the stored record's `to` is `CONTACT_TO`; a JSON post to `/go/newsletter/subscribe` with `sec-fetch-site: cross-site` answers 403.

- [ ] **Step 2: Run to see them fail**

Run: `node --test tests/unit/go-reference.test.js`
Expected: the three identity tests fail (`form.js` does not exist in the kit, the other two differ), and the form posts answer 400.

- [ ] **Step 3: Bring the kits up to date**

Cloudflare: copy `form.js`, `contact.js`, `newsletter.js`, `notify.js`, `shared.js`, `guard.js` and `problem.js` from `functions/_lib/go/`, and change the kit's router where a copied module's exports changed. Express: copy `form.js` as it is (Node has `Request` and `Response`), add to `src/shared.js` a pair of functions that turn an Express request into a `Request` and write a `Response` back, and have the contact and newsletter routes call `readForm` and the answering functions through them, with the same checks in the same order as the live modules. Development stub: read a urlencoded body with `URLSearchParams` on those three routes, and answer a navigation with a 303 to `GO_DONE_URL` or a small page. Each README says which encodings the routes take and names `CONTACT_DONE_URL` and `NEWSLETTER_DONE_URL`.

- [ ] **Step 4: Run and commit**

Run: `node --test tests/unit/go-reference.test.js`
Expected: all pass (the Express tests pass locally and are reported as skipped where its dependencies are not installed).

```bash
git add admin/reference-implementations tests/unit/go-reference.test.js
git commit -m "feat(reference): the starter kits take form posts and refuse unsafe requests from other sites"
```

### Task 26: The email form runs on the coordinator

**Files:**
- Modify: `src/lib/form-coordinated.js`, `src/lib/vb-service.js`, `src/utils/email-form-init.js`, `tests/unit/vb-service.test.js`, `tests/components/email-newsletter-forms.spec.js`

**Interfaces:**
- Consumes: `vb:request` and `vb:response`; `VBService.resolve(role)`.
- Produces:
  - `COORDINATED` becomes `'form[data-validate], form[data-submit], form[data-vb-email-form], form[data-vb-newsletter-form]'`. The coordinator gates these forms from the start, whichever script loads first. Until the utility has loaded, such a form submits natively to its `action`.
  - `VBService.headers(): Record<string, string>`, a copy of the configured headers.
  - `data-vb-email-form` after this task: on set-up it sets `data-submit="fetch"` and `data-response="json"` (an authored value that differs is replaced, with a console warning). On `vb:request` it replaces the request with `POST VBService.resolve('contact')`, `content-type: application/json`, the configured service headers, the original `Accept`, and a body that is the form data set's text entries as one flat object; then it fires `vb-email-form:submitting`. On `vb:response` it fires `vb-email-form:success` with `{ id }` and resets the form unless `data-vb-email-no-reset` is present, or `vb-email-form:error` with `{ status, body, outcome }`.
  - Removed from the utility: its own submit listener and in-flight guard, `collectData`, the `[data-vb-email-status]` element, `data-vb-email-success`, `data-vb-email-error` and `data-vb-email-loading-label`. The coordinator shows the outcome: `[data-form-success]` or the generated message (`data-message-success`), field messages at their fields, and the form-level region.

- [ ] **Step 1: Rewrite the tests for the new behaviour**

In `email-newsletter-forms.spec.js`, `CONTACT` loses `<output data-vb-email-status>` and gains `action="/go/contact"`. The email tests become:

```js
test('posts the fields to /go/contact as JSON, never a recipient, and says so', async ({ page }) => {
  const sent = recordRequests(page);
  await accept(page);
  await loadForm(page, CONTACT('data-vb-email-to="victim@example.com"'), EMAIL_READY);
  await fillContact(page);
  const events = page.evaluate(() => new Promise((resolve) => {
    const seen = [];
    document.addEventListener('vb-email-form:submitting', () => seen.push('submitting'));
    document.addEventListener('vb-email-form:success', (e) => { seen.push(`success:${/** @type {CustomEvent} */ (e).detail.id}`); resolve(seen); });
  }));
  await page.click('#go');
  expect(await events).toEqual(['submitting', 'success:msg_test']);
  await expect(page.locator('form [data-form-success]')).toHaveText('Sent. Thank you.');
  await expect(page.locator('#m')).toHaveValue('');
  expect(sent.map((r) => ({ method: r.method, path: r.path, body: JSON.parse(r.body) }))).toEqual([
    { method: 'POST', path: '/go/contact', body: { name: 'Ada', email: 'ada@example.com', subject: 'Hello', message: 'A note.' } },
  ]);
});

test('a refused send keeps what was typed and shows each message at its field', async ({ page }) => {
  await page.route('**/go/**', (route) => route.fulfill({
    status: 422, contentType: 'application/problem+json',
    body: JSON.stringify({ type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'The message was not sent.',
      errors: [{ detail: 'Enter an email address like name@example.com.', pointer: '#/email' }, { detail: 'Enter a message.', pointer: '#/message' }] }),
  }));
  await loadForm(page, CONTACT(), EMAIL_READY);
  await fillContact(page);
  const detail = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb-email-form:error', (e) => {
    const d = /** @type {CustomEvent} */ (e).detail;
    resolve({ status: d.status, outcome: d.outcome, title: d.body.title });
  }, { once: true })));
  await page.click('#go');
  expect(await detail).toEqual({ status: 422, outcome: 'invalid', title: 'Unprocessable Content' });
  const region = page.locator('form [data-form-error]');
  await expect(region).toContainText('Email: Enter an email address like name@example.com.');
  await expect(region).toContainText('Message: Enter a message.');
  await expect(region).toContainText('The message was not sent.');
  await expect(page.locator('#e')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#m')).toHaveValue('A note.');
});

test('a 503 shows the server\'s reason nowhere and the form\'s own failure text', async ({ page }) => {
  await page.route('**/go/**', (route) => route.fulfill({ status: 503, contentType: 'application/problem+json',
    body: '{"type":"about:blank","title":"Service Unavailable","status":503,"detail":"The contact form is not set up on this site."}' }));
  await loadForm(page, CONTACT('data-message-network="We could not send that. Please try later."'), EMAIL_READY);
  await fillContact(page);
  await page.click('#go');
  await expect(page.locator('form [data-form-error]')).toHaveText('We could not send that. Please try later.');
  await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
  await expect(page.locator('#m')).toHaveValue('A note.');
});

test('data-vb-email-no-reset keeps the fields; the service address and headers come from VBService', async ({ page }) => {
  let seen = null;
  await page.route('https://api.example/**', (route) => {
    seen = { url: route.request().url(), app: route.request().headers()['x-app'] };
    return route.fulfill({ status: 202, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"status":"queued","id":"m2"}' });
  });
  await page.route('https://api.example/**', (route) => (route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } })
    : route.fallback()));
  await loadForm(page, CONTACT('data-vb-email-no-reset'), EMAIL_READY);
  await page.evaluate(() => /** @type {any} */ (window).VB.service.configure({ headers: { 'X-App': 'vb' }, services: { contact: 'https://api.example/contact' } }));
  await fillContact(page);
  await page.click('#go');
  await expect(page.locator('form')).toHaveAttribute('data-success', '');
  expect(seen).toEqual({ url: 'https://api.example/contact', app: 'vb' });
  await expect(page.locator('#m')).toHaveValue('A note.');
});
```

The tests under "V8" and "one sender, one request" keep their assertions on what is sent, and lose the lines that read `[data-vb-email-status]`. "An authored `data-submit="fetch"`…" becomes: an authored `data-submit="event"` is replaced by `fetch`, and the console says so. Add to `tests/unit/vb-service.test.js`: `VBService.headers()` returns the configured headers, and changing the object it returns changes nothing.

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/email-newsletter-forms.spec.js -g 'email' --project=desktop --reporter=line; node --test tests/unit/vb-service.test.js`
Expected: the four tests above fail (`[data-form-success]` is not there, the events' details differ); `VBService.headers is not a function`.

- [ ] **Step 3: Rewrite the utility as an adapter**, and widen `COORDINATED`.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/email-newsletter-forms.spec.js tests/components/autosave-submit.spec.js tests/components/form-contract.spec.js --reporter=line; node --test tests/unit/vb-service.test.js`
Expected: all pass.

```bash
git add src/lib/form-coordinated.js src/lib/vb-service.js src/utils/email-form-init.js tests
git commit -m "refactor(email-form)!: the coordinator sends and shows the result; the utility supplies the service address"
```

### Task 27: The newsletter form runs on the coordinator

**Files:**
- Modify: `src/utils/newsletter-form-init.js`, `tests/components/email-newsletter-forms.spec.js`

**Interfaces:**
- Consumes: the same events and `VBService` members as task 26.
- Produces: in `subscribe` and `unsubscribe` mode the utility works as the email form does: `data-submit="fetch"`, `data-response="json"`, a replaced request to `POST VBService.resolve('newsletter') + '/subscribe'` or `'/unsubscribe'` with the body `{ email, lists }`, where `lists` is the checked `lists` checkboxes, else the ids in `data-vb-newsletter-lists`. Events: `vb-newsletter-form:submitting` `{ mode }`, `:success` `{ mode, lists, response }`, `:error` `{ mode, status, body, outcome }`. A subscribe form resets on success unless `data-vb-newsletter-no-reset` is present. Its own checks ("Email is required.", "Pick at least one list.") go: the server answers 422 and the coordinator shows the message at the field. `preferences` mode is unchanged, with its own sender and `[data-vb-newsletter-status]`.

- [ ] **Step 1: Write the failing tests**

```js
const NEWSLETTER = (mode = '', attrs = '') => `<form action="/go/newsletter/${mode || 'subscribe'}" method="post" data-vb-newsletter-form${mode ? `="${mode}"` : ''} ${attrs}>
  <label for="ne">Email</label><input id="ne" name="email" type="email">
  <fieldset><legend>Lists</legend>
    <label><input type="checkbox" name="lists" value="weekly-digest" checked> Weekly</label>
    <label><input type="checkbox" name="lists" value="release-notes"> Releases</label></fieldset>
  <button type="submit" id="go">Subscribe</button></form>`;
const NEWSLETTER_READY = 'form[data-vb-newsletter-form-init]';

test('newsletter: one JSON request with the email and the checked lists, and the coordinator says it worked', async ({ page }) => {
  const sent = recordRequests(page);
  await page.route('**/go/**', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["weekly-digest"]}' }));
  await loadForm(page, NEWSLETTER(), NEWSLETTER_READY);
  await page.fill('#ne', 'ada@example.com');
  const detail = page.evaluate(() => new Promise((resolve) => document.addEventListener('vb-newsletter-form:success', (e) => resolve(/** @type {CustomEvent} */ (e).detail), { once: true })));
  await page.click('#go');
  expect(await detail).toEqual({ mode: 'subscribe', lists: ['weekly-digest'], response: { status: 'subscribed', lists: ['weekly-digest'] } });
  await expect(page.locator('form [data-form-success]')).toHaveText('Sent. Thank you.');
  await expect(page.locator('#ne')).toHaveValue('');
  expect(sent.map((r) => ({ path: r.path, body: JSON.parse(r.body) }))).toEqual([
    { path: '/go/newsletter/subscribe', body: { email: 'ada@example.com', lists: ['weekly-digest'] } },
  ]);
});

test('newsletter: the server\'s messages appear at the email field and the list group', async ({ page }) => {
  await page.route('**/go/**', (route) => route.fulfill({ status: 422, contentType: 'application/problem+json',
    body: JSON.stringify({ type: 'about:blank', title: 'Unprocessable Content', status: 422,
      errors: [{ detail: 'Enter an email address like name@example.com.', pointer: '#/email' }, { detail: 'Choose at least one list.', pointer: '#/lists' }] }) }));
  await loadForm(page, NEWSLETTER(), NEWSLETTER_READY);
  await page.click('#go');
  const region = page.locator('form [data-form-error]');
  await expect(region).toContainText('Email: Enter an email address like name@example.com.');
  await expect(region).toContainText('Lists: Choose at least one list.');
});

test('newsletter: with no list checked the default lists are sent; unsubscribe goes to its own route', async ({ page }) => {
  const sent = recordRequests(page);
  await page.route('**/go/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"unsubscribed","lists":["release-notes"]}' }));
  await loadForm(page, NEWSLETTER('unsubscribe', 'data-vb-newsletter-lists="release-notes"').replace(' checked', ''), NEWSLETTER_READY);
  await page.fill('#ne', 'ada@example.com');
  await page.click('#go');
  await expect(page.locator('form')).toHaveAttribute('data-success', '');
  expect(sent.map((r) => ({ path: r.path, body: JSON.parse(r.body) }))).toEqual([
    { path: '/go/newsletter/unsubscribe', body: { email: 'ada@example.com', lists: ['release-notes'] } },
  ]);
});
```

The existing newsletter tests under "V8" and "one sender, one request" keep their assertions on what is sent, and lose the lines that read `[data-vb-newsletter-status]`.

- [ ] **Step 2: Run to see them fail**

Run: `npx playwright test tests/components/email-newsletter-forms.spec.js -g 'newsletter:' --project=desktop --reporter=line`
Expected: 3 failed: no `[data-form-success]`; the messages are not shown; with an empty email the utility stops before any request.

- [ ] **Step 3: Rewrite subscribe and unsubscribe as an adapter**, leaving `preferences` mode as it is.

- [ ] **Step 4: Run and commit**

Run: `npx playwright test tests/components/email-newsletter-forms.spec.js tests/components/autosave-submit.spec.js --reporter=line`
Expected: all pass.

```bash
git add src/utils/newsletter-form-init.js tests/components/email-newsletter-forms.spec.js
git commit -m "refactor(newsletter-form)!: subscribe and unsubscribe run on the coordinator"
```

### Task 28: Every rule has a test; document, ship Part D and close step 3

**Files:**
- Create: `tests/unit/form-spec-coverage.test.js`
- Modify: `tests/unit/go-guard.test.js` (the `describe` title gains `[F-Z2]`), `site/src/pages/docs/extensibility/service-contracts.html`, `site/src/pages/docs/attributes/data-vb-email-form.html`, `site/src/pages/docs/attributes/data-vb-newsletter-form.html`, `demos/examples/demos/email-form-contact.html`, `demos/examples/demos/newsletter-form.html`, `admin/reference/syntax.md`, `CHANGELOG.md`

- [ ] **Step 1: Write the coverage test**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const spec = readFileSync('admin/specs/form-submission-v1.md', 'utf8');
const rules = [...spec.matchAll(/^\| (F-[A-Z]\d+) \|/gm)].map((m) => m[1]);
const tests = ['tests/unit', 'tests/components']
  .flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => join(dir, f)))
  .filter((file) => !file.endsWith('form-spec-coverage.test.js'))
  .map((file) => readFileSync(file, 'utf8')).join('\n');

test('the contract has its 68 rules', () => assert.equal(rules.length, 68));

test('every rule of the contract is named by a test', () => {
  const unnamed = rules.filter((id) => !new RegExp(`\\b${id}\\b`).test(tests));
  assert.deepEqual(unnamed, []);
});
```

Run: `node --test tests/unit/form-spec-coverage.test.js`
Expected: both pass. A rule it lists has no test: add the id to the title of the test that pins it, or write that test.

- [ ] **Step 2: Write the documentation and update the demos**

- `service-contracts.html`: for `/go/contact` and the two newsletter POST routes, the encodings they read, what a navigation gets and what a `fetch()` gets, `CONTACT_DONE_URL` and `NEWSLETTER_DONE_URL`, the newsletter's errors as problem JSON with their two pointers; under "Common conventions", that every unsafe route refuses a request from another site unless its origin is in `GO_ALLOWED_ORIGINS`, and which routes still answer every origin. Link the contract document.
- The two utility pages: the form works without script when its `action` is the service route; with script the coordinator sends and shows the result; the events and their details; the attributes that are gone and what replaces each (`[data-form-success]` or `data-message-success`, `[data-form-error]` or `data-message-network`, `data-loading` on the button).
- The two demos: `action` is the service route, the status element is gone, and the contact demo keeps answering in the page. Their baselines change: update only those two with `npx playwright test tests/visual/demos.spec.js -g 'email-form-contact|newsletter-form' --update-snapshots` and look at the four images.
- `CHANGELOG.md`: `### Added` "**The contact and newsletter forms work without JavaScript.** `/go/contact` and `/go/newsletter` read urlencoded, multipart and JSON, and answer a navigation with a redirect to `CONTACT_DONE_URL` or `NEWSLETTER_DONE_URL`, or with a page of their own."; `### Changed` (breaking), one entry each: the email and newsletter utilities run on the form coordinator, with the list of removed attributes and their replacements; `/go/newsletter` answers errors as RFC 9457 problems and no longer sends `Access-Control-Allow-Origin: *`; the unsafe `/go/newsletter` and `/go/notify` routes refuse requests from other sites.

- [ ] **Step 3: Ship**

Follow "Shipping a part". Live checks, each harmless on a site with no inbox: `curl -X POST https://vanilla-breeze.com/go/contact -H 'Sec-Fetch-Mode: navigate' -H 'Accept: text/html' -d 'name=a'` answers 503 with an HTML page (problem JSON before the deployment); a newsletter subscribe with `Sec-Fetch-Site: cross-site` answers 403 (201 before, so run it only after the first check has switched).

```bash
git add tests/unit/form-spec-coverage.test.js tests/unit/go-guard.test.js site/src/pages/docs demos admin/reference/syntax.md CHANGELOG.md tests/visual/baselines
git commit -m "docs(forms): first-party forms without script; a test for every rule of the contract"
bd close bv9q9 --reason="Form Next step 3, Part D: docs/plans/2026-12-05-001-feat-form-next-step-3-plan.md"
bd update to4b9 --notes="Steps 1 to 3 shipped. Step 4 (attribute pages, patterns, lint rules, demo endpoints: ctagb) is next."
```

## Decisions made while this plan was carried out

The plan was carried out on 2026-12-06, in one session, with an independent review of each part before its push. Where a task's text above and the code differ, the code and its tests are right, and the task text is the record of the first intent. This section is the list of every call that was made where the plan was silent, wrong, or overtaken by a review: what was decided, then what it costs if the call was wrong. Where a later line reverses an earlier one, the earlier one says so.

`T` and a number is a task. "Final(A)" to "Final(D)" are the fix passes that followed the four reviews. "declined" marks a behaviour a reviewer set aside as outside the plan, which was then ruled on here.

### Setup

1. Worked in the existing checkout on `work/next`, no separate worktree — the owner's five untracked files share the tree (never staged).
2. Tasks tracked in the ledger and beads, not harness todos — none.
3. One independent review per part, before that part's push (four in all) — three extra reviews.
4. Findings graded Minor were fixed in each part's fix pass too (the owner's standing "just do them"); design-dependent ones became beads — time on polish.
5. `readBody` written in `form.js` at task 6; `contact.js`'s copy removed at task 23 — two copies for a while.

### Part A (tasks 1 to 3)

6. T1: `calendar-wc` sets its form value at set-up; `data-selection="none"` still submits nothing — none.
7. T2: `calendar-wc`'s value setter moves the view to the first selected date and is strict about dates — a script-set far date makes the calendar jump there.
8. T2: six tests beyond the brief, each mutation-checked — none.
9. T3: also corrected `time-picker.html` and `combobox.html` statements made untrue by tasks 1 and 2 — none.
10. Final(A): the real fix for I1 (the name on the inner input as the one submitting control) not done; bead `hqqle` — with the documented no-script markup, Chromium and WebKit still do not restore date-picker, time-picker, color-picker and combo-box after Back.
11. Final(A): `calendar-wc` ignores a value naming a day the user could not pick — a script cannot show an existing booking on a now-disabled day.
12. Final(A): a form reset clears `calendar-wc` (the plan: return to its set-up value) — a calendar a script pre-selects is emptied by Reset.
13. Final(A): VBElement's early-property fix applies to every component — a component whose setter now runs with an early value behaves differently at load.
14. Part A: the tracker export closing `nklgk` rode with Part B's next commit — the bead showed closed on the remote one part later.

### Part B (tasks 4 to 14)

15. T6: the empty-file test writes the multipart body by hand with `filename=""` (Node's FormData cannot produce what a browser sends) — none.
16. T6: the generated page says to use Back and offers "open the form again, empty" — wording.
17. T7: 14 unit tests where the brief names three — about 100 lines of test.
18. T7: the test-server adapter builds the Request on the Host the client used — none.
19. T8: an unknown `data-value-type` blames no control in `formToJSON`; `checkForm` reports it as an authoring error — none while `checkForm` runs first.
20. T8: 27 browser tests where the brief has 19, and 9 unit tests — test time.
21. T9: 47 tests where the brief has 28 — test time.
22. T9: a promoted header's value is the control's form-data entry; a value with a line break or beyond Latin-1 is an authoring error — a form whose typed header value has such a character cannot be sent until it changes.
23. T9: encoding checked whenever the method is not GET; `method="dialog"` is an authoring error in fetch mode; a GET or DELETE with a file puts the file's name in the query and warns — a console message an author did not expect.
24. T9: `formToJSON` gained a fourth parameter (controls to leave out) — none.
25. T10: one added conformance case and stricter checks on three — none.
26. T11: three tests beyond the brief; "nothing is sent" asserts no request of any kind leaves the page — none.
27. T12: `form-request.js` exports `valueFits(control)` and the gate calls it — one more export.
28. T12: the recheck on input is one capture-phase listener on the form — a control tied by `form=""` from outside is checked on submit only.
29. T12: the type check runs after `data-match` and never touches another check's custom validity — a field with both shows the match message first.
30. T12: a custom element in a form-field failing its type is listed in the summary and stops the submission — none.
31. Final(B): reverses part of T8: "1.5" in a German page and "1,5" in an English one are read as one and a half (never 15) — none found; the one two-way shape is still refused.

### Part C (tasks 15 to 22)

32. T15: a JSON Pointer is percent-decoded only in its fragment form — a server that percent-encodes a plain pointer gets its message in the form-level region.
33. T15: `Retry-After` is whole seconds or a date starting with a weekday name — an unusual date format means the form can be sent again at once.
34. T16: ten tests beyond the brief's fourteen — test time.
35. T16: a `Location` is followed only to an `http` or `https` address (never `javascript:`) — a server that names an app scheme after a write is shown as a plain success.
36. T16: an `aria-busy` the author had on the form is given back when the request ends — none.
37. T16: every outcome that is not an acceptance shows the server's own `detail`, a 500's too — SUPERSEDED by the Part C review (see Final(C)): only a 4xx shows the server's words.
38. T17: two tests and one assertion beyond the brief — test time.
39. T18: the brief's "an hour is cut to a minute" test passed for the wrong reason; it now waits for the busy state and checks 59 s and 61 s — none.
40. T18: a request with a file has no time limit even with `data-timeout` — SUPERSEDED by the Part C review: an explicit numeric `data-timeout` applies to uploads too.
41. T18: `data-timeout` is plain digits; "", "soon", "-5", "30s" leave the default; a huge number is cut to the timer's maximum — an author who writes `data-timeout=""` for "none" gets 30 s (0 means none).
42. T18: a submit that closes a dialog is not dropped during a busy wait — none seen.
43. T18: during the wait a MutationObserver keeps `aria-disabled` on the submit control — one observer per busy wait.
44. T18: the "still sending" announcement goes into the open dialog; an empty `data-message-sending` announces nothing — none seen.
45. T18: a time limit writes one `console.warn` naming the limit and `data-timeout` — console noise on slow servers.
46. T19: five tests beyond the brief's five — test time.
47. T19: a cancelled `vb:response` for a busy answer leaves no wait, and a cancelled 205 resets nothing — an application that cancels and sends again at once reaches the server before the delay it asked for.
48. T19: `vb:response` also fires when `fetch()` refused the request outright: one `vb:response` per submission that got past `vb:request` — none seen.
49. T20: a server-rendered message is held as `setError()` holds one but is not the control's custom validity — it does not show as `:invalid` in CSS keyed on the pseudo-class (`data-invalid` and `aria-invalid` are set).
50. T20: seven tests beyond the brief's four — test time.
51. T20: the coordinator takes back every message a field holds at the next submit, an application's own `setError()` included — an application that used `setError()` as a standing rule must use `setCustomValidity` (in the changelog).
52. Part C: the last attempt's messages are taken back at the click on a submit control when the browser will validate the form — a click the browser then stops for another field has already taken the server's messages away; `requestSubmit()` from script is still stopped by a held message until the field is edited. REPLACED by no. 83.
53. T21: `replaceForm` takes the nodes, not the parsed document — none.
54. T21: a 2xx HTML answer with nothing in it is `success`, not `content` (F-O3 amended) — a server that means "remove the form" by an empty page gets the success message.
55. T21: files go to the arriving form only after a refusal (F-R6 amended) — REFINED by the Part C review: "refused" is a non-2xx, or a 2xx re-render that says something is wrong.
56. T21: what an answer holds in `<noscript>` is turned back into text before insertion (F-R4 amended) — none seen.
57. T21: when nothing in F-R5's list arrived, focus goes to the first element that arrived (F-R5 amended) — a confirmation paragraph gets a focus outline.
58. T21: "status region" in F-R5 means `role="status"` or `role="alert"`, laid out; a bare `<output>` is not one — a re-rendered form whose only status is a bare `<output>` gets focus on its first element.
59. T21: a summary the server rendered is shown and left as it is until the next submit — after a correction it still lists the field until they submit, as with script off.
60. T21: the CSS that shows a server-rendered summary needs errors in `[data-summary-list]` — a summary without the list markup stays collapsed.
61. T21: one `console.warn` per page when a form with no id is sent back by the server — console noise.
62. T21: relative addresses in an answer are not rewritten — REVISED by the Part C review: addresses are resolved against the address that answered (see Final(C)).
63. T21: the "no action" test now ends with the page's own answer in the form's place — none.
64. Part C: a form the server rendered in direct answer carries `data-vb-rerendered`, and autosave restores nothing into it — a field the server's template does not refill is empty after an invalid post, as with script off; the draft comes back at the next visit.
65. Part C: an autosave restore leaves alone a control that already matches the draft (no events, no "Draft restored") — code that waited for `autosave:restore` to learn a draft exists is not told about one that changes nothing.
66. T22: the re-render case also asserts the server's summary can be seen in both modes — test time.

### Part C: the end of the build, and the review's fix pass

67. T22: the form page's autosave summary says a draft is cleared "when a submission is accepted" — none.
68. Part C: a dialog's Cancel during a busy wait leaves the wait and its message (F-O7 amended) — a page that expects Cancel to clear the busy message keeps it until the next real submit or a reset.
69. Part C: the fetch demo's form and the copyable docs samples carry an id — moot for the two one-line samples, which were later replaced.
70. Final(C), C1 (b): what arrives showing an error in the form's own markup (`aria-invalid="true"`, `data-invalid`, a filled summary, a shown `[data-form-error]`) is a refusal at any status: no `data-success`, the draft is kept, files are carried (F-R6, F-S3 amended) — a server that marks a field invalid on a page it means as an acceptance keeps the draft and the files.
71. Final(C), C1 (a): a 2xx page that takes the form's place, does not hold the form and has a password field is not taken as acceptance (rendered; draft kept), and is not called "denied"; the same for a followed redirect that ends on such a page — a sign-up that rightly ends on a sign-in form keeps its draft until the next accepted submission.
72. Final(C), I7: a fourth event, `vb:rerender` (bubbles, not cancelable, `{ form, replacement, response }`), fires on what arrived; the contract gains F-R7 (69 rules) — one more public event name to keep.
73. Final(C), I6: a submit that closes a dialog passes the in-flight guard; the request is not stopped, and its outcome is shown when it arrives — a user who cancels expects the request to stop; it may still be accepted.
74. Final(C), M7: during a busy wait every submit control is `aria-disabled` (not a dialog-closing one, not one the author marked); a reset leaves the busy message; when the wait is over the region says so with a new text, `data-message-retry` ("You can try again now.") — one more message attribute.
75. Final(C) (declined 10): a 2xx with `Location` and a JSON body is `success`, not `redirect` (F-O2 amended) — a server that sends 2xx, Location and JSON and means "go there" gets the success message.
76. Final(C) (declined 15): an opaque origin ("null") is never the page's own — a sandboxed page's own `data:` answers are not rendered.
77. Final(C) (T16 reversed): the server's own words are shown for a 4xx only; a 5xx shows the form's own text — a server whose 5xx `detail` was meant for the visitor no longer shows it.
78. Final(C) (declined 14): the default text for "denied" is "This was refused. You may need to sign in again." — wording; `data-message-denied` sets it.
79. Final(C) (T18 reversed): a `data-timeout` the author wrote limits a request with a file too; with none written an upload has no limit — a form that sets `data-timeout` for its text fields and takes a large file abandons a slow upload at that limit.
80. Final(C), M15 (declined 17): an answer the page's policy does not let script parse (Trusted Types) is not rendered; its status decides, and the console says so — on such a page a 200 that holds the form again with errors is shown as a success.
81. Final(C) (T21 reversed): `action` and `formaction` in a form that arrives are read against the answer's base (its `<base href>`, else the address that answered) — other relative addresses in what arrives (links, images) are still read against the page's address.
82. Final(C) (declined 12): the coordinator knows its forms by element (a WeakSet), so a copy of an enhanced form is enhanced when it joins the page — none known.
83. Final(C), M8 (the "taken back at the click" ruling replaced): where the browser validates the form, a message from a JSON answer is shown and held and is not custom validity; `setError(message, { blocking: false })`; the document-level click listener is gone — such a message does not make the control `:invalid`, so the next submit is not stopped by it.
84. Final(C), I1 (declined 5): bot-protection signals pass to the form that arrives on `vb:rerender`, and a Turnstile widget is set up again there; each form gets its own widget — one more widget render per re-render.
85. Final(C), M16: the Task 22 ruling about sample ids is moot (samples replaced); the 30-second limit and the Location navigation are listed as breaking — none.
86. Final(C) (declined 3): docs and contract say a PUT, PATCH or DELETE is answered with 303 or 204 with Location, never 301 or 302 — none.
87. Final(C) (declined 8): F-R1 stands (the element with the form's id replaces it); docs say to give the form an id nothing else uses — a form with a generic id can be replaced by an unrelated element of an error page that reuses the id.
88. Final(C) (declined 9): F-R2 stands; the docs have "When not to use fetch mode" — a small form whose answer is a whole page gets that page's `<main>` in its place.
89. Final(C) (declined 11): a script inside a `<template>` in the answer stays, and runs if the page stamps the template — none beyond what the application's own HTML can already do.
90. Final(C) (declined 2): after a redirect back to the form page the draft is kept and put back — where the server normalised a value, the field shows the user's own writing again until the next save.
91. Final(C) (declined 4): the wizard's saved state is cleared at `vb:beforesubmit` even when the post is refused; recorded on bead `34zk4` — a wizard loses its step after a refusal until that bead is done.
92. Final(C) (declined 6): the contract's error shapes stand (problem JSON, a map under `errors`, a plain list); bead `xrzdy` proposes letting a `vb:response` listener hand back a translated problem — a site with another backend's shape writes more code than it should.
93. Final(C) (declined 7): what a screen reader says after a re-render needs a person with one — in the open questions.
94. Final(C) (declined 13): no limit on the size of an answer — a very large page is parsed on the main thread.
95. Final(C) (declined 16): forms inside shadow roots are not coordinated, as before — none new.
96. Final(C) (declined 18): the once-only input listener `mapServerErrors` adds per message stays — a few idle closures on a field refused repeatedly and never edited.
97. Final(C) (declined 19): the 30-second default is the design's number, not confirmed by the owner — an open question; the changelog lists it as breaking.

### Part A, the reviewer's set-aside lines

98. `data-show-when` does not re-evaluate when a date-picker, combo-box or calendar-wc changes (older; bead `5f6yp`) — a condition on such a component updates only at load and when a native control changes.
99. Without script six components submit nothing: the rule is about the upgraded component, and the docs now say so — none.
100. `calendar-wc` loses `data-tentative` on reconnect while a range is half picked (older, cosmetic) — none.
101. No `calendar:navigate` when the setter moves the view (keyboard paging does not fire it either) — none.
102. Draft autosave skips components with no `name` property (older; bead `hf5no`) — a draft does not hold those components' values.
103. date-picker's restore accepts a disabled date its setter refuses (older; noted in `hqqle`) — none new.
104. `calendar-wc.value` is `null` when empty where the others give `''` (older public API) — none; the form value is `''` either way.
105. A multi calendar submits one string of dates (the plan's choice) — one entry per date would change a documented format.
106. Whether a screen reader announces the month when a restore moves the view needs a manual check — a silent view change for a screen-reader user after Back.

### Part B, contract readings and the reviewer's set-aside lines

107. T8 (F-J8): a custom element gives the entries it set, so nothing chosen leaves the key out; a fixed shape comes from `data-value-type` or a name ending `[]` — an API that wants a key for an empty custom element needs one of those two.
108. T8 (F-J13): only text a person typed is read with the page's locale; a hidden input, a select, a number input and a custom element are read as code writes a number — a component that submits a localised number must submit a plain one.
109. T8 (F-J13): a typed number that could be read two ways is refused — PARTLY REVERSED by the Part B review (no. 31): a lone separator is the decimal point.
110. Final(B), C1: "1.234" in a German page stays 1234 and "1,234" in an English one stays 1234 — someone who types a full stop for the decimal in a German page with exactly three decimals is read as 1234.
111. Final(B), I1: the index limit stays 999; the defence is the two budgets — a form that really leaves more than 10,000 gaps is refused.
112. Final(B) (declined 5): a control named after a method of the form itself (`setAttribute`, `querySelector` …) still stops the coordinator for that form, which is left to the browser with a console error — such a form submits natively, unvalidated by the library.
113. Final(B), Minor 8: the gate judges the control's own value, not the entry a `formdata` listener sets (bead `7vim5`) — a field with `data-value-type` and a third-party normaliser is refused although what would be sent fits.
114. Final(B), Minor 14: the helper returns form data in objects with no prototype and an ordinary `__proto__` key; handlers read fields by name — a careless handler copies a hostile `__proto__` onto its own object.
115. Final(B) (declined 1): an authored `novalidate` with `data-submit` alone still validates (bead `37u1l`) — a design question beside `data-validate`.
116. Final(B) (declined 2): fetch mode always sends UTF-8 and ignores `accept-charset` — a form on a non-UTF-8 page sends different bytes with script than without.
117. Final(B) (declined 6): `Authorization` may be promoted from markup — none the library adds.
118. Final(B) (declined 7): `readForm` hands any JSON shape to the handler and reads a body of unknown type as JSON — a handler that trusts a shape.
119. Final(B) (declined 8): a DELETE is read from the query only (F-M6, F-Z1) — none.
120. Final(B) (declined 9): whether the generated page is localised was left to tasks 23 and 24 — done there (no. 134).
121. Final(B) (declined 11): a summary link to a custom element that cannot take focus does nothing (older; bead `8m1zf`) — none new.
122. Final(B) (declined 14): `data-value-type` holds native-mode and event-mode forms too (the plan's call) — none.
123. Final(B) (declined 15): the catch around response handling in `fetchSubmit` stayed until task 16 rewrote it — none.
124. Final(B) (declined 16): the core bundle's budget is raised when a pass puts it over, with a dated comment — a larger bundle until `v6qb`.
125. Final(B) (declined 17): the 28 rules of Parts C and D were cited by no test at that point, by scope — closed by task 28's coverage test.

### Part D (tasks 23 to 28)

126. T23: `CONTACT_DONE_URL` is held to more than the plan's rule: `/\host`, white space and control characters are refused too; the check is `donePath()`, shared with the newsletter and the kits — a done page whose path holds a space or a backslash cannot be named.
127. T23: an empty urlencoded or multipart body is an invalid form (422), not a 400; an empty body that says it is JSON stays a 400 — none known.
128. T23: tests beyond the brief (mistyped done-URLs, the listed origin named, a 413 page, an empty form, names written to hurt) — test time.
129. T24: "closed without storage" is checked inside the handlers, after the cross-site check; the newsletter answers 503 "The newsletter is not set up on this site." and tells the operator why in the log — none.
130. T24: a subscription that names no list the site offers is a 422 (it used to answer 201 and store nothing); unsubscribe takes any list id — a client that relied on the silent 201.
131. T24: `guard()` names a listed origin on a safe request too — a listed origin can read the GET answers of guarded routes, which is what listing it means.
132. T24: a missing address and a malformed one get one message; the two POST routes read at most 32 KB; preferences keeps the `/go` envelope for its own errors — wording.
133. T25: the Cloudflare kit's `notify.js` is the kit's own, not the live module (the live one also serves this site's release notes); it has the same checks, tested — one file to keep in step by hand.
134. T23 (from Final(B) declined 9): `page()`, `invalid()` and `refuse()` take the generated page's own sentences from the caller (`text: { title, back, again, lang }`) — four options nobody may use.
135. T25: the Express routes read the body with `express.raw()` and hand the bytes to `readForm()` — the body is buffered up to the limit before it is read.
136. T25: the development stub uses `CONTACT_DONE_URL` and `NEWSLETTER_DONE_URL`, not the plan's one `GO_DONE_URL`, and reads multipart; flat field names only — none.
137. T26: the adapter builds its body from a second FormData of the form inside `vb:request` — a page's own `formdata` listener runs twice for one submission of these two forms.
138. T26: the body is the text entries as one flat object, a repeated name is a list, the pressed button's entry is in it; passwords and files are left out (for files, REVERSED by no. 155) — a service that wanted a checkbox as true or false now gets its value, or nothing.
139. T26: what the two adapters share is in `src/lib/service-form.js` — one more small module.
140. T26: an authored `data-response` that is not "json" is replaced too, with a warning; a `redirect` outcome counts as success for the utility's events; the error event carries status 0 and the body text when no answer arrived — none known.
141. T27: an unsubscribe form is not reset after a success, and the success event's lists are the ones sent — an unsubscribe form keeps the address in view.
142. T27: preferences mode always claims `data-submit="event"`; its sender, status element and text attributes stay — none.
143. Part D: tasks 26 and 27 are one commit (they share a spec file) — a larger commit.
144. T28: the coverage test expects 69 rules, checks no id is used twice, and reads the name-path fixture — none; the count is the contract's own.
145. T28: each utility page has a "Changed in this version" table and says where a server's message appears as the code has it — wording.
146. T28: the unsubscribe example uses `data-message-success`, so its form stays in view — an author who copies it gets the generated status line, not a panel of their own.
147. T28: the preferences example keeps an `action` of the site's own and says that route is the author's to write — an example names a route no kit serves.
148. T28: the docs name the routes that refuse another site one by one; the preferences read is unreadable from another site, not refused — wording.
149. T28 (my own finding, outside the plan): `GET /go/notify/subscribe`, a list for every origin, no longer returns the email stored with a subscription (live and the three kits) — a deployment that read addresses from the public list reads its store instead.
150. T28: `preflight()` takes the methods of a path that are for every origin and answers by the method asked about; task 24 had closed the open list's preflight — a preflight about GET on that one path tells any origin GET is allowed, which it is.
151. T28: besides the plan's two curl checks, the live check is a GET-only browser script that answers each form's request in the page — none; deleted after the run.

### Part D, the review's fix pass (Final(D))

152. I2: a preflight for a listed origin allows `Content-Type`, `Authorization` and the headers the request asks about; the open list's preflight does the same — a listed origin may send any header to a guarded route; the handlers read none of them.
153. M1: the form handlers answer anything but a POST with 405, by one check after the body is read (a second, earlier check was removed when a mutation showed it changed nothing) — a GET to a closed endpoint is told 503, not 405.
154. M2: on the two adapters a `data-header` field goes as its header to a service on the page's own origin and stays in the body for another origin; `takeEntry()` is shared with `planRequest` — where the form's action is on another origin and the service is not, the value stays in the body.
155. M3 (b): of a chosen file the name is sent in the JSON body, as a urlencoded form sends it (reverses part of no. 138) — a file's name reaches a service that did not get it before.
156. M4: the two utility error events carry `timedOut` — one more key in two event details.
157. M7: the endpoint's own confirmation page links back to the page the form came from; a reload of it still re-sends, and the docs say to name a done page — one more sentence on the page; another language sets `text.onward`.
158. M8: an address too long for a storage key is a 422 on the POST routes and "no subscriptions" on the preferences read — a caller of preferences cannot tell "none" from "cannot be stored".
159. M9: the Express kit's README says to set `trust proxy`; the kit does not set it — an operator who skips the README loses the link back on the kit's pages.
160. (declined 1): an `http` origin for an `https` host is still let through when `Sec-Fetch-Site` is absent — in a browser without that header, a page over plain http on the same host can post to the https endpoint.
161. (declined 3, 4): no proof of ownership for a newsletter address, no credentials for notify subscriptions — bead `vocmi`, open question.
162. (declined 5): the form-level region's lines are block elements; no defect — none seen.
163. Part C: its build commit was made without switching branches (the tree of `work/next` plus the 27 build files, by git plumbing), because the working tree held Part D's fix pass — none seen; the pushed tree is the one that was tested.

### Open questions for the owner

1. The 30-second default time limit is the design's number and was never confirmed (no. 97). It is listed as a breaking change.
2. Should a dialog's Cancel stop a request that is on its way? Today the request goes on, and its outcome is shown when it arrives (no. 73).
3. The wording of `data-message-retry` ("You can try again now.") and of the default for "denied" (nos. 74, 78).
4. A 2xx page with a password field that takes the form's place is not treated as an acceptance (no. 71). It is a guess at "you have been signed out".
5. What a screen reader says after a re-render, and when a restore moves the calendar's view, needs a person with a screen reader (nos. 93, 106).
6. `/go/notify`, `/go/feed` and `/go/email` keep the `/go` error envelope; only the three form routes answer with RFC 9457 problems.
7. Bot protection has no documentation page.
8. A wizard loses its saved step after a refused post (bead `34zk4`), and server-rendered errors inside a wizard are untested.
9. The two adapters build a second form data set, so a page's own `formdata` listener runs twice for one submission of those forms (no. 137).
10. Who may list and remove notify subscriptions, and proof of ownership for a newsletter address (bead `vocmi`, no. 161). Nothing here sends mail to an address a visitor typed; that still waits for a confirmed opt-in.
11. From step 2, still open: when html-star's H1 to H4 happen.
