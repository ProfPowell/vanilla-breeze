/**
 * ThemeManager: apply a brand or mode without saving it.
 *
 * setMode/setBrand take { persist: false } so a page-scoped picker can
 * change one page only. Loads a fresh copy of the module on a plain page.
 */

import { test, expect } from 'playwright/test';

const STORE_KEY = 'vb:theme:current';

/** Load a fresh ThemeManager on a page with no theme preference stored. */
async function boot(page, htmlAttrs = '') {
  /* A bare page, so the only ThemeManager is the one loaded below. */
  await page.unroute('**/__tm-blank.html').catch(() => {});
  await page.route('**/__tm-blank.html', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html lang="en"${htmlAttrs}><head><title>tm</title></head><body></body></html>`,
  }));
  await page.goto('/__tm-blank.html');
  await page.evaluate(async () => {
    localStorage.clear();
    const { ThemeManager } = await import('/src/lib/theme-manager.js');
    await ThemeManager.init();
    window.__TM = ThemeManager;
  });
}

const stored = (page) => page.evaluate((k) => localStorage.getItem(k), STORE_KEY);

test.describe('ThemeManager persist:false', () => {
  test('setBrand with persist:false applies but does not save', async ({ page }) => {
    await boot(page);
    const before = await stored(page);
    await page.evaluate(() => window.__TM.setBrand('nord', { persist: false }));
    await expect(page.locator('html')).toHaveAttribute('data-theme', /nord/);
    expect(await stored(page)).toBe(before);
  });

  test('setMode with persist:false applies but does not save', async ({ page }) => {
    await boot(page);
    const before = await stored(page);
    await page.evaluate(() => window.__TM.setMode('dark', { persist: false }));
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
    expect(await stored(page)).toBe(before);
  });

  test('persist:false still fires vb:theme-change and updates state', async ({ page }) => {
    await boot(page);
    const detail = await page.evaluate(async () => {
      const got = new Promise((r) => window.addEventListener('vb:theme-change', (e) => r(e.detail), { once: true }));
      window.__TM.setMode('dark', { persist: false });
      return got;
    });
    expect(detail.mode).toBe('dark');
    expect(await page.evaluate(() => window.__TM.load().mode)).toBe('dark');
  });

  test('a storage event does not override a page-local pick', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.setBrand('nord', { persist: false }));
    await page.evaluate(() => {
      const data = { mode: 'light', brand: 'swiss', v: 1 };
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'vb:theme:current',
        newValue: JSON.stringify({ data }),
      }));
    });
    await page.waitForTimeout(300);
    await expect(page.locator('html')).toHaveAttribute('data-theme', /nord/);
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /swiss/);
  });

  test('a storage event still applies when nothing was page-local', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      const data = { mode: 'light', brand: 'swiss', v: 1 };
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'vb:theme:current',
        newValue: JSON.stringify({ data }),
      }));
    });
    await expect(page.locator('html')).toHaveAttribute('data-theme', /swiss/);
  });

  test('setBrand with no options still saves', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.setBrand('nord'));
    await expect.poll(() => stored(page)).toContain('nord');
  });

  test('setMode with no options still saves', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.setMode('dark'));
    await expect.poll(() => stored(page)).toContain('dark');
  });

  const storedData = async (page) => JSON.parse(await stored(page))?.data;

  test('a later save does not store an unsaved brand', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.setBrand('nord', { persist: false }));
    await page.evaluate(() => window.__TM.setBorderStyle('sharp'));
    await expect.poll(async () => (await storedData(page))?.borderStyle).toBe('sharp');
    expect((await storedData(page)).brand).toBe('default');
    await expect(page.locator('html')).toHaveAttribute('data-theme', /nord/);
    expect(await page.evaluate(() => window.__TM.load().brand)).toBe('nord');
  });

  test('a later save does not store an unsaved mode', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.setMode('dark', { persist: false }));
    await page.evaluate(() => window.__TM.setAccent('ocean'));
    await expect.poll(async () => (await storedData(page))?.accent).toBe('ocean');
    expect((await storedData(page)).mode).toBe('auto');
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  });

  test('a later setBrand with default persist saves it', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.setBrand('nord', { persist: false }));
    await page.evaluate(() => window.__TM.setBrand('swiss'));
    await expect.poll(async () => (await storedData(page))?.brand).toBe('swiss');
    await expect(page.locator('html')).toHaveAttribute('data-theme', /swiss/);
  });

  test('reset() then an unsaved pick is not leaked by a later save', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.reset());
    await page.evaluate(() => window.__TM.setBrand('nord', { persist: false }));
    await page.evaluate(() => window.__TM.setBorderStyle('sharp'));
    await expect.poll(async () => (await storedData(page))?.borderStyle).toBe('sharp');
    expect((await storedData(page)).brand).toBe('default');
  });

  test('reset() on a page-local page still clears the store', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.setBrand('swiss'));
    await expect.poll(async () => (await storedData(page))?.brand).toBe('swiss');
    await page.evaluate(() => window.__TM.setBrand('nord', { persist: false }));
    await page.evaluate(() => window.__TM.reset());
    await expect.poll(() => stored(page)).toBeNull();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /nord/);
    // A later persisting change stores defaults plus that change, never the pick.
    await page.evaluate(() => window.__TM.setBorderStyle('sharp'));
    await expect.poll(async () => (await storedData(page))?.borderStyle).toBe('sharp');
    expect((await storedData(page)).brand).toBe('default');
  });

  test('a page-local page keeps other tabs\' saved prefs for its next save', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.setBrand('nord', { persist: false }));
    await page.evaluate(() => {
      const data = { mode: 'light', brand: 'swiss', accent: 'teal', v: 1 };
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'vb:theme:current',
        newValue: JSON.stringify({ data }),
      }));
    });
    await page.waitForTimeout(200);
    await expect(page.locator('html')).toHaveAttribute('data-theme', /nord/);
    await page.evaluate(() => window.__TM.setBorderStyle('sharp'));
    await expect.poll(async () => (await storedData(page))?.borderStyle).toBe('sharp');
    const data = await storedData(page);
    expect(data.accent).toBe('teal');
    expect(data.brand).not.toBe('nord');
    await expect(page.locator('html')).toHaveAttribute('data-theme', /nord/);
  });

  test('reset() on a normal page still clears the store', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__TM.setBrand('swiss'));
    await expect.poll(async () => (await storedData(page))?.brand).toBe('swiss');
    await page.evaluate(() => window.__TM.reset());
    await expect.poll(() => stored(page)).toBeNull();
  });

  test('a pinned page saves the resolved brand with a default save', async ({ page }) => {
    await boot(page, ' data-theme="nord"');
    await page.evaluate(() => window.__TM.setMode('dark'));
    await expect.poll(async () => (await storedData(page))?.mode).toBe('dark');
    expect((await storedData(page)).brand).toBe('nord');
  });
});
