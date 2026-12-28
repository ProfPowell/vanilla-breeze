/**
 * data-submit="fetch": what the form does with each kind of answer.
 * Posts go to /__form/* on scripts/test-server.mjs, so redirects, error
 * statuses and a server that never answers are real.
 * Tests the working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { loadForm, recordRequests, serveSource } from '../support/form-page.js';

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
    // The request is held open long enough for all three actions on a slow machine.
    await loadForm(page, form('/__form/slow?ms=1500').replace('<p data-form-success',
      '<button type="submit" id="alt" formaction="/__form/slow?ms=1500&amp;alt=1">Save a copy</button><p data-form-success'));
    await page.focus('#t');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.click('#alt');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sentLines(sent)).toEqual(['POST /__form/slow?ms=1500']);
  });

  test('the form can be sent again once the first request has settled', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/error'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
    await page.click('#go');
    await expect.poll(() => sent.length).toBe(2);
  });
});

test.describe('V2: an unsupported method or encoding is an error, not a silent change', () => {
  for (const [name, attrs, button, said] of [
    ['[F-M3] method="query"', 'method="query"', '', /cannot send this form: method="query"/],
    ['[F-M3] formmethod="trace" on the button', 'method="post"', 'formmethod="trace"', /cannot send this form: method="trace"/],
    ['[F-E2] enctype="text/xml"', 'method="post" enctype="text/xml"', '', /cannot send this form: enctype="text\/xml"/],
    ['[F-E2] formenctype="text/xml" on the button', 'method="post"', 'formenctype="text/xml"', /cannot send this form: enctype="text\/xml"/],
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
      await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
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
    await expect(page.locator('form')).toHaveAttribute('data-error', 'invalid');
    // Focus and view go to one place: the region that carries the messages.
    await expect(region).toBeFocused();
    const described = await page.locator('#code').evaluate((el) =>
      (el.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent).join('|'));
    expect(described).toBe('Code: That code has expired.');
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
    // Each message is a line of its own (a block), so read the text as rendered.
    await expect(page.locator('[data-form-error]')).toHaveText('Your session has expired. We could not save your details.', { useInnerText: true });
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
    await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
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
    // Activate #go from focus so macOS WebKit (which does not focus <button> on click)
    // starts with focus on the submitter, verifying submit preserves it.
    await page.locator('#go').focus();
    await page.keyboard.press('Enter');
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
    await loadForm(page, BARE().replace('/__form/ok', '/__form/slow?ms=1500'));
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

  test('a reset after a success keeps the success message', async ({ page }) => {
    await loadForm(page, BARE());
    await page.click('#go');
    const status = page.locator('[data-form-success]');
    await expect(status).toHaveText('Sent. Thank you.');
    await page.evaluate(() => document.querySelector('form').reset());
    await page.waitForTimeout(150);
    await expect(status).toBeVisible();
    await expect(status).toHaveText('Sent. Thank you.');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
  });

  test('a success message left showing after the page cleared data-success is hidden by the next submit', async ({ page }) => {
    await loadForm(page, form('/__form/ok'));
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toBeVisible();
    // The page lets the user send another one, and the next attempt fails.
    await page.evaluate(() => {
      const f = document.querySelector('form');
      delete f.dataset.success;
      f.setAttribute('action', '/__form/error');
    });
    await page.evaluate(() => document.querySelector('form').requestSubmit());
    await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
    await expect(page.locator('[data-form-success]')).toBeHidden();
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
    await loadForm(page, `<form data-submit="fetch" action="/__form/slow?ms=1500" method="post">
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

test.describe('V5: a redirect is acceptance only when it led somewhere that worked', () => {
  test('a redirect to a page that fails keeps the user on the form, with an error', async ({ page }) => {
    await loadForm(page, form('/__form/redirect?to=error'));
    const url = page.url();
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'failure');
    await expect(page.locator('form')).not.toHaveAttribute('data-success');
    await expect(page.locator('form')).not.toHaveAttribute('data-submitting');
    await expect(page.locator('#t')).toHaveValue('Hello');
    expect(page.url()).toBe(url);
  });

  for (const status of [307, 308]) {
    test(`a ${status}, which re-sends the POST, to an endpoint with field errors shows them`, async ({ page }) => {
      const sent = recordRequests(page);
      await loadForm(page, INVALID().replace('action="/__form/invalid"', `action="/__form/redirect?to=invalid&amp;status=${status}"`), UPGRADED);
      const url = page.url();
      await page.click('#go');
      await expect(page.locator('form-field')).toContainText('That address is already registered.');
      await expect(page.locator('form')).toHaveAttribute('data-error', 'invalid');
      expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual(['POST /__form/redirect', 'POST /__form/invalid']);
      expect(page.url()).toBe(url);
    });
  }

  for (const status of [301, 302, 303, 307, 308]) {
    test(`a ${status} that leads to a page takes the user there`, async ({ page }) => {
      await loadForm(page, form(`/__form/redirect?status=${status}`));
      await Promise.all([page.waitForURL('**/__form/landed'), page.click('#go')]);
      await expect(page.locator('#landed')).toBeVisible();
    });
  }

  test('a redirect to an answer that is not a page is a success here, not a navigation', async ({ page }) => {
    await loadForm(page, form('/__form/redirect?to=ok'));
    const url = page.url();
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toBeFocused();
    expect(page.url()).toBe(url);
  });

  test('Back after a redirect returns to the form', async ({ page }) => {
    await loadForm(page, form('/__form/redirect'));
    const url = page.url();
    await Promise.all([page.waitForURL('**/__form/landed'), page.click('#go')]);
    await page.goBack();
    expect(page.url()).toBe(url);
  });

  test('a redirect back to the form\'s own page is not taken as acceptance: the draft survives', async ({ page }) => {
    await serveSource(page);
    // A form with no id: it cannot be found in the page the redirect leads
    // to, so the page loads again. (With an id it is re-rendered in place:
    // tests/components/form-rerender.spec.js.)
    await page.goto('/__form/back?key=back-1&id=');
    await page.waitForSelector('form[data-vb-enhanced][data-autosave-init]', { state: 'attached', timeout: 5000 });
    await page.fill('#note', 'Half a page of work');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('vb:autosave:back-1'))).toContain('Half a page of work');
    await page.evaluate(() => { window.__before = true; });
    await page.click('#go');
    // The server sends the browser back here: the page loads again.
    await page.waitForFunction(() => !window.__before && !!document.querySelector('form[data-autosave-init]'));
    await expect(page.locator('#note')).toHaveValue('Half a page of work');
  });

  test('a restore from the back/forward cache also clears the accepted mark', async ({ page }) => {
    await loadForm(page, form('/__form/hang'));
    await page.click('#go');
    await page.evaluate(() => {
      document.querySelector('form').dataset.success = '';
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await expect(page.locator('form')).not.toHaveAttribute('data-success');
    await expect(page.locator('form')).not.toHaveAttribute('data-submitting');
  });

  test('if the page never leaves, the form is released after a while as a success', async ({ page }) => {
    await page.clock.install();
    await loadForm(page, form('/__form/redirect'));
    await page.evaluate(() => addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = ''; }));
    page.on('dialog', (dialog) => dialog.dismiss()); // "Stay on this page"
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    await expect(page.locator('form')).toHaveAttribute('data-submitting', '');
    await page.clock.fastForward(11000);
    await expect(page.locator('form')).not.toHaveAttribute('data-submitting');
    await expect(page.locator('[data-form-success]')).toBeVisible();
  });
});

test.describe('V3: a server message describes the previous attempt only', () => {
  test('a second attempt reaches the server even when the flagged field was not edited', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, INVALID(), UPGRADED);
    await page.click('#go');
    await expect(page.locator('#code')).toHaveAttribute('aria-invalid', 'true');
    await page.evaluate(() => { document.querySelector('form').setAttribute('action', '/__form/ok'); });
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => r.path)).toEqual(['/__form/invalid', '/__form/ok']);
    await expect(page.locator('#code')).not.toHaveAttribute('aria-invalid');
    await expect(page.locator('#code')).not.toHaveAttribute('aria-describedby');
  });

  test('editing a flagged field removes its line from the form-level region', async ({ page }) => {
    await loadForm(page, INVALID(), UPGRADED);
    await page.click('#go');
    const region = page.locator('[data-form-error]');
    await expect(region).toContainText('Code: That code has expired.');
    await page.fill('#code', '5678');
    await expect(region).not.toContainText('That code has expired.');
    await expect(region).toContainText('Plan: Choose a plan.');
    await expect(page.locator('#code')).not.toHaveAttribute('aria-describedby');
  });

  test('form.reset() clears every server message', async ({ page }) => {
    await loadForm(page, INVALID(), UPGRADED);
    await page.click('#go');
    await expect(page.locator('[data-form-error]')).toBeVisible();
    await page.evaluate(() => document.querySelector('form').reset());
    await expect(page.locator('#code')).not.toHaveAttribute('aria-invalid');
    await expect(page.locator('[data-form-error]')).toBeHidden();
    expect(await page.locator('form').evaluate((f) => f.checkValidity())).toBe(true);
  });

  test('an error keyed to the submit button\'s name does not jam the form', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, `<form data-validate data-submit="fetch" action="/__form/invalid" method="post">
      <label for="t">Title</label><input id="t" name="title" value="Hello">
      <button type="submit" id="go" name="plan" value="pro">Choose Pro</button>
    </form>`);
    await page.click('#go');
    await expect(page.locator('[data-form-error]')).toContainText('Choose a plan.');
    expect(await page.locator('#go').evaluate((b) => b.validity.valid)).toBe(true);
    await page.click('#go');
    await expect.poll(() => sent.length).toBe(2);
  });

  test('a custom element that cannot carry a message still gets it shown, with its label', async ({ page }) => {
    await loadForm(page, `<form data-validate data-submit="fetch" action="/__form/invalid" method="post">
      <x-code name="code" aria-label="Access code"></x-code>
      <x-plan name="plan" aria-label="Plan"></x-plan>
      <x-plan name="token"></x-plan>
      <button type="submit" id="go">Save</button>
    </form>
    <script>
      // Like a form-associated component with no setCustomValidity of its own.
      customElements.define('x-code', class extends HTMLElement {
        static formAssociated = true;
        #internals = this.attachInternals();
        get name() { return this.getAttribute('name'); }
        get willValidate() { return this.#internals.willValidate; }
      });
      // Like one that has a name attribute and no name property.
      customElements.define('x-plan', class extends HTMLElement {
        static formAssociated = true;
        #internals = this.attachInternals();
      });
    </script>`);
    await page.click('#go');
    const region = page.locator('[data-form-error]');
    await expect(region).toContainText('Access code: That code has expired.');
    await expect(region).toContainText('Plan: Choose a plan.');
    // No label of any kind: the name attribute is the last resort, as for a native control.
    await expect(region).toContainText('token: Your session has expired.');
    await expect(region).toContainText('We could not save your details.');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'invalid');
  });

  test('a custom element in a form-field with a name attribute and no name property gets the message on its field', async ({ page }) => {
    await loadForm(page, `<form data-validate data-submit="fetch" action="/__form/invalid" method="post">
      <form-field><label for="r">Plan rating</label>
        <star-rating id="r" name="plan" label="Plan rating"></star-rating><output class="error"></output></form-field>
      <button type="submit" id="go">Save</button>
    </form>`, UPGRADED);
    expect(await page.locator('star-rating').evaluate((el) => 'name' in el && typeof el.name === 'string')).toBe(false);
    await page.click('#go');
    await expect(page.locator('form-field output.error')).toHaveText('Choose a plan.');
    await expect(page.locator('[data-form-error]')).not.toContainText('Choose a plan.');
  });

  test('messages that are lists are joined, and a value that is not a message is not shown as one', async ({ page }) => {
    await page.route('**/api/errors', (route) => route.fulfill({
      status: 422, contentType: 'application/json',
      body: JSON.stringify({ errors: { code: ['Too short.', 'Digits only.'], _form: { nested: true }, other: 7 } }),
    }));
    await loadForm(page, `<form data-validate data-submit="fetch" action="/api/errors" method="post">
      <label for="code">Code</label><input id="code" name="code" value="1">
      <button type="submit" id="go">Save</button></form>`);
    await page.click('#go');
    const region = page.locator('[data-form-error]');
    await expect(region).toContainText('Code: Too short. Digits only.');
    await expect(region).not.toContainText('[object Object]');
    await expect(region).toContainText('7');
  });

  test('[F-O5] errors that are not a map: the data was refused, and the form says so in its own words', async ({ page }) => {
    await page.route('**/api/errors', (route) => route.fulfill({
      status: 422, contentType: 'application/json', body: JSON.stringify({ errors: 'nope' }),
    }));
    await loadForm(page, form('/api/errors'));
    await page.click('#go');
    await expect(page.locator('[data-form-error]')).toHaveText('This was not accepted. Check what you entered and try again.');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'invalid');
  });
});

test.describe('review fixes: smaller things', () => {
  test('method="POST" in capitals is a POST', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/ok', 'method="POST" enctype="APPLICATION/X-WWW-FORM-URLENCODED"'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => `${r.method} ${r.path} ${r.body}`)).toEqual(['POST /__form/ok title=Hello']);
  });

  test('a control named "action" does not change where the form is sent', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/ok').replace('<button', '<input type="hidden" name="action" value="save"><button'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sent.map((r) => r.path)).toEqual(['/__form/ok']);
  });

  test('a form with no action is sent to the page\'s own address, whatever <base> says', async ({ page }) => {
    const posts = [];
    page.on('request', (r) => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname); });
    await loadForm(page, `<form data-validate data-submit="fetch" method="post">
      <label for="t">Title</label><input id="t" name="title" value="Hello">
      <button type="submit" id="go">Save</button></form>`);
    await page.evaluate(() => {
      const base = document.createElement('base');
      base.href = '/__form/error';
      document.head.prepend(base);
    });
    await page.click('#go');
    await expect.poll(() => posts).toEqual([new URL(page.url()).pathname]);
    // The page answered the post with itself, and a 2xx page is content
    // (F-O3): what is in its <main> takes the form's place. That is the
    // form again, as the page first had it.
    await expect(page.locator('form[data-vb-enhanced]')).toHaveCount(1);
    await expect(page.locator('form')).not.toHaveAttribute('data-success', /.*/);
    await expect(page.locator('#t')).toHaveValue('Hello');
  });

  test('a loading button does not start for a method that cannot be sent', async ({ page }) => {
    await loadForm(page, `<form data-validate data-submit="fetch" action="/__form/ok" method="query">
      <label for="t">Title</label><input id="t" name="title" value="Hello">
      <button type="submit" id="go" data-loading="Saving">Save</button></form>`);
    const realError = [];
    page.on('console', (m) => { if (m.type() === 'error') realError.push(m.text()); });
    await page.click('#go');
    await expect(page.locator('[data-form-error]')).toBeVisible();
    await expect(page.locator('#go')).not.toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled');
  });

  test('with data-submit alone, a check the browser cannot make is reported by the browser', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, `<form data-submit="fetch" action="/__form/ok" method="post">
      <label for="a">Password</label><input id="a" name="a" type="password">
      <label for="b">Again</label><input id="b" name="b" type="password" data-match="a">
      <button type="submit" id="go">Save</button></form>`);
    await page.evaluate(() => {
      window.__reported = 0;
      const original = HTMLFormElement.prototype.reportValidity;
      HTMLFormElement.prototype.reportValidity = function reportValidity() { window.__reported += 1; return original.call(this); };
      // Filled without input events, as autofill or a password manager may do.
      document.getElementById('a').value = 'one';
      document.getElementById('b').value = 'two';
    });
    await page.click('#go');
    await expect.poll(() => page.evaluate(() => window.__reported)).toBe(1);
    expect(await page.locator('#b').evaluate((el) => el.validationMessage)).toBe('Values do not match');
    expect(sent).toEqual([]);
  });

  test('scrolling to an invalid field is not animated when the user prefers reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loadForm(page, `<form data-validate data-submit="fetch" action="/__form/ok" method="post">
      <label for="t">Title</label><input id="t" name="title" required>
      <button type="submit" id="go">Save</button></form>`);
    await page.evaluate(() => {
      window.__scrolls = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function scrollIntoView(options) { window.__scrolls.push(options?.behavior ?? 'auto'); return original.call(this, options); };
    });
    await page.click('#go');
    await expect(page.locator('#t')).toBeFocused();
    expect(await page.evaluate(() => window.__scrolls)).not.toContain('smooth');
  });
});
