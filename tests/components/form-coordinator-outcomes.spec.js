/**
 * data-submit="fetch": what the form does with each kind of answer.
 * Posts go to /__form/* on scripts/test-server.mjs, so redirects, error
 * statuses and a server that never answers are real.
 * Tests the working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { loadForm, recordRequests } from '../support/form-page.js';

/** A fetch-mode form with one field and an authored success message. */
const form = (action, attrs = 'method="post"') => `
  <form data-validate data-submit="fetch" action="${action}" ${attrs}>
    <label for="t">Title</label><input id="t" name="title" value="Hello">
    <button type="submit" id="go">Save</button>
    <p data-form-success hidden>Saved.</p>
  </form>`;

const sentLines = (sent) => sent.map((r) => `${r.method} ${r.path}${r.search}`);

test.describe('V1: one request per submission', () => {
  test('Enter twice and a second button send one request (Review Focus 1)', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/slow?ms=400').replace('<p data-form-success',
      '<button type="submit" id="alt" formaction="/__form/slow?ms=400&amp;alt=1">Save a copy</button><p data-form-success'));
    await page.focus('#t');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.click('#alt');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sentLines(sent)).toEqual(['POST /__form/slow?ms=400']);
  });

  test('the form can be sent again once the first request has settled', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/error'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'network');
    await page.click('#go');
    await expect.poll(() => sent.length).toBe(2);
  });
});

test.describe('V2: an unsupported method or encoding is an error, not a silent change', () => {
  for (const [name, attrs, button, said] of [
    ['method="put"', 'method="put"', '', /cannot send method="put"/],
    ['formmethod="delete" on the button', 'method="post"', 'formmethod="delete"', /cannot send method="delete"/],
    ['method="dialog"', 'method="dialog"', '', /cannot send method="dialog"/],
    ['enctype="application/json"', 'method="post" enctype="application/json"', '', /cannot send enctype="application\/json"/],
    ['formenctype="application/json" on the button', 'method="post"', 'formenctype="application/json"', /cannot send enctype="application\/json"/],
  ]) {
    test(`${name}: nothing is sent and the form says so`, async ({ page }) => {
      const sent = recordRequests(page);
      const logged = [];
      page.on('console', (m) => { if (m.type() === 'error') logged.push(m.text()); });
      await loadForm(page, `<form data-validate data-submit="fetch" action="/__form/ok" ${attrs}>
        <label for="t">Title</label><input id="t" name="title" value="Hello">
        <button type="submit" id="go" ${button}>Save</button>
      </form>`);
      await page.click('#go');
      await expect(page.locator('[data-form-error]')).toBeVisible();
      await expect(page.locator('[data-form-error]')).toHaveText('Something went wrong. Please try again.');
      await expect(page.locator('form')).toHaveAttribute('data-error', 'network');
      await expect(page.locator('form')).not.toHaveAttribute('data-submitting');
      await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled');
      await expect(page.locator('#t')).toHaveValue('Hello');
      expect(sent).toEqual([]);
      expect(logged.some((line) => said.test(line))).toBe(true);
    });
  }

  test('a GET form ignores enctype, as the browser does', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/ok', 'method="get" enctype="application/json"'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sentLines(sent)).toEqual(['GET /__form/ok?title=Hello']);
  });
});
