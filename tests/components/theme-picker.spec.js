/**
 * Theme Picker Web Component Behavior Tests
 *
 * Tests lifecycle (upgrade guard, reconnect), inline variant visibility,
 * and mode toggle functionality.
 */

import { test, expect } from 'playwright/test';

const inlinePage = '/docs/examples/demos/theme-picker-inline.html';

const waitForUpgrade = (page) =>
  page.waitForSelector('theme-picker[data-upgraded]', { timeout: 10_000 });

test.describe('theme-picker', () => {

  test('renders with data-upgraded', async ({ page }) => {
    await page.goto(inlinePage);
    await waitForUpgrade(page);

    await expect(page.locator('theme-picker')).toHaveAttribute('data-upgraded', '');
  });

  test('inline variant is visible', async ({ page }) => {
    await page.goto(inlinePage);
    await waitForUpgrade(page);

    const picker = page.locator('theme-picker[variant="inline"]');
    await expect(picker).toBeVisible();

    /* The panel should be visible immediately (no trigger needed) */
    /* Always visible, so it is a named group rather than a dialog */
    const panel = picker.locator('.panel');
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute('role', 'group');
    await expect(panel).toHaveAttribute('aria-label', /\S/);
  });

  test('reconnect does not duplicate the panel', async ({ page }) => {
    await page.goto(inlinePage);
    await waitForUpgrade(page);

    const panelCountBefore = await page.evaluate(() => {
      const picker = document.querySelector('theme-picker');
      return picker.querySelectorAll('.panel[role="group"]').length;
    });

    /* Remove and re-append the element */
    await page.evaluate(() => {
      const picker = document.querySelector('theme-picker');
      const parent = picker.parentElement;
      parent.removeChild(picker);
      parent.appendChild(picker);
    });

    await waitForUpgrade(page);

    const panelCountAfter = await page.evaluate(() => {
      const picker = document.querySelector('theme-picker');
      return picker.querySelectorAll('.panel[role="group"]').length;
    });

    expect(panelCountAfter).toBe(panelCountBefore);
  });

  test('mode toggle changes the theme mode', async ({ page }) => {
    await page.goto(inlinePage);
    await waitForUpgrade(page);

    /* Click the "dark" mode option — the styled label is the click surface
       (it covers the radio input) */
    const darkOption = page.locator('theme-picker label.seg', {
      has: page.locator('input[type="radio"][value="dark"]'),
    });
    await darkOption.click();

    /* The html element should reflect the mode change */
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  });

  test('the theme select is named once, by its label, with no group around it', async ({ page }) => {
    await page.goto(inlinePage);
    await waitForUpgrade(page);

    const select = page.locator('theme-picker select.theme-select');
    await expect(select).not.toHaveAttribute('aria-label');
    await expect(select).not.toHaveAttribute('aria-labelledby');
    await expect(select).toHaveAccessibleName('Theme');
    const sources = await select.evaluate((el) => {
      const sel = /** @type {HTMLSelectElement} */ (el);
      const panel = sel.closest('.panel');
      /* Every grouping ancestor between the select and the panel */
      const groups = [];
      for (let n = sel.parentElement; n && n !== panel; n = n.parentElement) {
        if (n.matches('fieldset, [role="group"], [role="radiogroup"]')) groups.push(n.tagName);
      }
      return {
        labels: [...sel.labels].map((l) => ({ text: l.textContent.trim(), visible: l.getClientRects().length > 0 })),
        groups,
        title: sel.hasAttribute('title'),
        /* The mode radios keep their fieldset */
        modeGroup: !!panel.querySelector('fieldset[role="radiogroup"] > legend'),
      };
    });
    expect(sources.labels).toEqual([{ text: 'Theme', visible: true }]);
    expect(sources.groups).toEqual([]);
    expect(sources.title).toBe(false);
    expect(sources.modeGroup).toBe(true);
  });

  test.describe('scope', () => {
    const STORE_KEY = 'vb:theme:current';
    const fixture = (attrs) => `<!doctype html><html lang="en" data-theme="8bit"><head><meta charset="UTF-8"><title>scope</title>
<link rel="stylesheet" href="/src/main.css"></head><body>
<theme-picker variant="inline" themes="8bit nord" ${attrs}></theme-picker>
<script type="module" src="/src/main.js"></script></body></html>`;

    async function open(page, attrs) {
      await page.route('**/__scope.html', (route) => route.fulfill({ contentType: 'text/html', body: fixture(attrs) }));
      await page.goto('/__scope.html');
      await waitForUpgrade(page);
      await page.evaluate((k) => localStorage.removeItem(k), STORE_KEY);
    }
    const stored = (page) => page.evaluate((k) => localStorage.getItem(k), STORE_KEY);

    test('scope="page": a pick applies, is not saved, and a reload brings back the pinned theme', async ({ page }) => {
      await open(page, 'scope="page"');
      await page.locator('theme-picker select.theme-select').selectOption('nord');
      await expect(page.locator('html')).toHaveAttribute('data-theme', /nord/);
      expect(await stored(page)).toBeNull();
      await page.locator('theme-picker label.seg', { has: page.locator('input[value="dark"]') }).click();
      await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
      expect(await stored(page)).toBeNull();
      await page.reload();
      await waitForUpgrade(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', /8bit/);
      expect(await stored(page)).toBeNull();
    });

    test('scope="site" (and an unknown value): a pick is saved', async ({ page }) => {
      for (const attrs of ['', 'scope="site"', 'scope="bogus"']) {
        await page.unroute('**/__scope.html').catch(() => {});
        await open(page, attrs);
        expect(await stored(page)).toBeNull();
        await page.locator('theme-picker select.theme-select').selectOption('nord');
        await expect(page.locator('html')).toHaveAttribute('data-theme', /nord/);
        await expect.poll(() => stored(page)).toContain('nord');
      }
    });

    test('scope="page" set after the picker is live: the next pick is not saved', async ({ page }) => {
      await open(page, '');
      await page.locator('theme-picker').evaluate((el) => el.setAttribute('scope', 'page'));
      await page.locator('theme-picker select.theme-select').selectOption('nord');
      await expect(page.locator('html')).toHaveAttribute('data-theme', /nord/);
      expect(await stored(page)).toBeNull();
    });

    test('scope="page" with swatches: a pick applies, is not saved, reload restores the pinned theme', async ({ page }) => {
      await open(page, 'scope="page" swatches');
      await page.locator('theme-picker label.swatch-cell', { has: page.locator('input[value="nord"]') }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', /nord/);
      expect(await stored(page)).toBeNull();
      await page.reload();
      await waitForUpgrade(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', /8bit/);
      expect(await stored(page)).toBeNull();
    });
  });
});
