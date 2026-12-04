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

const UPGRADED = 'form[data-vb-enhanced] form-field[data-upgraded]';
const INVALID = (head = '') => `<form data-validate data-submit="fetch" action="/__form/invalid" method="post">${head}
  <form-field><label for="email">Email</label><input id="email" name="email" type="email" value="a@example.com"><output class="error"></output></form-field>
  <label for="code">Code</label><input id="code" name="code" value="1234">
  <fieldset><legend>Plan</legend>
    <label><input type="radio" name="plan" value="a" checked> A</label>
    <label><input type="radio" name="plan" value="b"> B</label>
  </fieldset>
  <input type="hidden" name="token" value="t-1">
  <button type="submit" id="go">Save</button>
</form>`;

test.describe('V3: every server error is visible', () => {
  test('with no summary, each message is at its field or in the form-level region (Review Focus 3)', async ({ page }) => {
    await loadForm(page, INVALID(), UPGRADED);
    await page.click('#go');
    const region = page.locator('[data-form-error]');
    await expect(region).toBeVisible();
    await expect(region).toHaveAttribute('role', 'alert');
    await expect(region).toContainText('Code: That code has expired.');
    await expect(region).toContainText('Plan: Choose a plan.');
    await expect(region).toContainText('Your session has expired.');
    await expect(region).toContainText('We could not save your details.');
    await expect(region).not.toContainText('already registered');
    await expect(region).toBeInViewport();
    await expect(page.locator('form-field')).toContainText('That address is already registered.');
    await expect(page.locator('#code')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[name="plan"]').first()).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('form')).toHaveAttribute('data-error', '');
    await expect(page.locator('#email')).toBeFocused();
  });

  test('with a summary, messages for controls are listed there and the rest in the form-level region', async ({ page }) => {
    await loadForm(page, INVALID(`<section data-form-summary role="alert" tabindex="-1" hidden>
      <h2 data-summary-heading>Fix</h2><ul data-summary-list></ul></section>`), UPGRADED);
    await page.click('#go');
    const summary = page.locator('[data-form-summary]');
    await expect(summary).toBeVisible();
    await expect(summary).toContainText('That address is already registered.');
    await expect(summary).toContainText('Code: That code has expired.');
    await expect(summary).toContainText('Plan: Choose a plan.');
    await expect(summary).toBeFocused();
    await expect(page.locator('[data-form-error]')).toHaveText('Your session has expired. We could not save your details.');
  });

  test('editing a field clears its message, and the authored error text returns for a later failure', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, INVALID('<p data-form-error role="alert" hidden>We could not send your message.</p>'), UPGRADED);
    await page.click('#go');
    await expect(page.locator('[data-form-error]')).toContainText('We could not save your details.');
    await page.fill('#email', 'b@example.com');
    await page.fill('#code', '5678');
    await page.check('[name="plan"][value="b"]');
    await expect(page.locator('#code')).not.toHaveAttribute('aria-invalid');
    await page.evaluate(() => { document.querySelector('form').action = '/__form/error'; });
    await page.click('#go');
    await expect(page.locator('[data-form-error]')).toHaveText('We could not send your message.');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'network');
    expect(sent.map((r) => r.path)).toEqual(['/__form/invalid', '/__form/error']);
  });
});

const BARE = (attrs = '') => `<form data-validate data-submit="fetch" action="/__form/ok" method="post" ${attrs}>
  <label for="t">Title</label><input id="t" name="title" value="Hello">
  <button type="submit" id="go">Save</button>
</form>`;

test.describe('V13: a success always says so', () => {
  test('with no success element, a status message appears and the form stays', async ({ page }) => {
    await loadForm(page, BARE());
    await page.click('#go');
    const status = page.locator('[data-form-success]');
    await expect(status).toHaveText('Sent. Thank you.');
    await expect(status).toBeVisible();
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toHaveAttribute('data-vb-generated', '');
    await expect(page.locator('#t')).toBeVisible();
    await expect(page.locator('#go')).toBeFocused();
  });

  test('data-message-success replaces the default text', async ({ page }) => {
    await loadForm(page, BARE('data-message-success="Gespeichert."'));
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toHaveText('Gespeichert.');
  });

  test('the next submit clears the message, and the next success shows it again', async ({ page }) => {
    await loadForm(page, BARE().replace('/__form/ok', '/__form/slow?ms=300'));
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toHaveText('Sent. Thank you.');
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toBeHidden();
    await expect(page.locator('[data-form-success]')).toHaveText('Sent. Thank you.');
    await expect(page.locator('[data-form-success]')).toBeVisible();
  });

  test('an authored success element still replaces the form and takes focus', async ({ page }) => {
    await loadForm(page, form('/__form/ok'));
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toBeFocused();
    await expect(page.locator('#t')).toBeHidden();
  });

  test('a success element nested in a wrapper is shown without blanking the form', async ({ page }) => {
    await loadForm(page, BARE().replace('</form>', '<footer><p data-form-success hidden>Saved.</p></footer></form>'));
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toBeVisible();
    await expect(page.locator('#t')).toBeVisible();
  });
});

test.describe('V5: a redirect is followed by the page', () => {
  test('the user lands on the page the server named, after one POST', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/redirect'));
    await Promise.all([page.waitForURL('**/__form/landed'), page.click('#go')]);
    await expect(page.locator('#landed')).toBeVisible();
    expect(sent.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual(['/__form/redirect']);
  });

  // Playwright does not look at a page while it is navigating away, so the
  // page records its own state as it leaves, and tries the second submit itself.
  test('until the page is left, the form stays in its sending state, shows no success message and sends nothing more', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/redirect'));
    await page.evaluate(() => {
      const el = document.querySelector('form');
      // The moment the redirect is accepted: a second submission arrives.
      new MutationObserver(() => {
        if (el.hasAttribute('data-success')) el.requestSubmit();
      }).observe(el, { attributes: true, attributeFilter: ['data-success'] });
      addEventListener('pagehide', () => {
        sessionStorage.setItem('left', JSON.stringify({
          submitting: el.hasAttribute('data-submitting'),
          success: el.hasAttribute('data-success'),
          message: getComputedStyle(el.querySelector('[data-form-success]')).display,
          fieldShown: getComputedStyle(document.getElementById('t')).display !== 'none',
        }));
      });
    });
    await Promise.all([page.waitForURL('**/__form/landed'), page.click('#go')]);
    const left = JSON.parse(await page.evaluate(() => sessionStorage.getItem('left')));
    expect(left).toEqual({ submitting: true, success: true, message: 'none', fieldShown: true });
    expect(sent.filter((r) => r.method === 'POST').length).toBe(1);
  });

  test('a page restored from the back/forward cache has a usable form (Review Focus 2)', async ({ page }) => {
    await loadForm(page, form('/__form/hang'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-submitting', '');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await expect(page.locator('form')).not.toHaveAttribute('data-submitting');
    await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled');
  });
});

test.describe('V6: data-submit works without data-validate', () => {
  test('fetch: the browser validates, then one request is sent', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, `<form data-submit="fetch" action="/__form/ok" method="post">
      <label for="t">Title</label><input id="t" name="title" required>
      <button type="submit" id="go">Save</button>
    </form>`);
    expect(await page.locator('form').evaluate((f) => f.noValidate)).toBe(false);
    await page.click('#go');
    await page.waitForTimeout(200);
    expect(sent).toEqual([]);
    await expect(page.locator('form')).not.toHaveAttribute('data-error');
    await page.fill('#t', 'Hello');
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sentLines(sent)).toEqual(['POST /__form/ok']);
  });

  test('event: vb:submit fires once with the form data', async ({ page }) => {
    await loadForm(page, `<form data-submit="event" action="/x">
      <label for="t">Title</label><input id="t" name="title" value="Hello">
      <button type="submit" id="go">Save</button></form>`);
    await page.evaluate(() => {
      window.__got = [];
      document.querySelector('form').addEventListener('vb:submit', (e) => window.__got.push(Object.fromEntries(e.detail)));
    });
    await page.click('#go');
    await expect.poll(() => page.evaluate(() => window.__got)).toEqual([{ title: 'Hello' }]);
  });

  test('a loading button follows the request and ignores a cancelled submission', async ({ page }) => {
    await loadForm(page, `<form data-submit="fetch" action="/__form/slow?ms=300" method="post">
      <label for="t">Title</label><input id="t" name="title" value="Hello">
      <button type="submit" id="go" data-loading="Saving">Save</button></form>`);
    await page.evaluate(() => {
      document.querySelector('form').addEventListener('vb:beforesubmit', (e) => { if (!window.__allow) e.preventDefault(); });
    });
    await page.click('#go');
    await page.waitForTimeout(100);
    await expect(page.locator('#go')).not.toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => { window.__allow = true; });
    await page.click('#go');
    await expect(page.locator('#go')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    await expect(page.locator('#go')).not.toHaveAttribute('aria-busy', 'true');
  });

  test('a wizard with data-submit completes once', async ({ page }) => {
    await loadForm(page, `<form data-wizard data-submit action="/__form/landed" method="get">
      <fieldset data-wizard-step><legend>A</legend><label for="a">A</label><input id="a" name="a" value="x"></fieldset>
    </form>`, 'form[data-wizard-enhanced][data-vb-enhanced]');
    await page.evaluate(() => {
      sessionStorage.setItem('completes', '0');
      document.querySelector('form').addEventListener('wizard:complete', () => {
        sessionStorage.setItem('completes', String(Number(sessionStorage.getItem('completes')) + 1));
      });
    });
    await Promise.all([
      page.waitForURL('**/__form/landed?**'),
      page.locator('form [type="submit"]').filter({ visible: true }).click(),
    ]);
    expect(await page.evaluate(() => sessionStorage.getItem('completes'))).toBe('1');
  });
});
