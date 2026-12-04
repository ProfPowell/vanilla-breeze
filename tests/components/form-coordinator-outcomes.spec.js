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
