import { test, expect } from 'playwright/test';

/**
 * Collect console errors and uncaught page errors on a page.
 * @param {import('playwright/test').Page} page
 */
function trackErrors(page) {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`http ${res.status()}: ${res.url()}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  return errors;
}

test.describe('docs/themes live theme stage & on-demand loading', () => {
  test('loads cleanly, fetches showcase/pack/community themes on demand, composes axes, and resets', async ({ page }) => {
    const errors = trackErrors(page);
    // Stub the Cloudflare Pages backend endpoint absent from the local static test server.
    await page.route('**/go/notify/messages', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: '[]',
      }),
    );

    await page.goto('/docs/themes/', { waitUntil: 'networkidle' });

    const stage = page.locator('#theme-stage');
    const brandSelect = page.locator('#theme-stage-brand');
    const accentSelect = page.locator('#theme-stage-accent');
    const modeSelect = page.locator('#theme-stage-mode');
    const snippet = page.locator('#theme-stage-snippet');
    const resetBtn = page.locator('#theme-stage-reset');

    await expect(stage).toBeVisible();
    await expect(brandSelect).toHaveValue('default');

    // Capture baseline root attributes & stage computed styles
    const baseline = await page.evaluate(() => {
      const stageEl = document.getElementById('theme-stage');
      const btn = stageEl?.querySelector('button');
      const card = stageEl?.querySelector('layout-card');
      const root = document.documentElement;
      return {
        rootTheme: root.getAttribute('data-theme'),
        rootAccent: root.getAttribute('data-accent'),
        rootMode: root.getAttribute('data-mode'),
        stageBg: stageEl ? getComputedStyle(stageEl).backgroundColor : '',
        btnRadius: btn ? getComputedStyle(btn).borderRadius : '',
        cardRadius: card ? getComputedStyle(card).borderRadius : '',
      };
    });

    // 1. Select non-core showcase theme: brutalist -> loads /cdn/themes/brutalist.css
    await brandSelect.selectOption('brutalist');
    await expect(stage).toHaveAttribute('data-theme', 'brutalist');
    await expect(page.locator('link[rel="stylesheet"][href="/cdn/themes/brutalist.css"]')).toHaveAttribute(
      'data-vb-theme-state',
      'ready',
    );
    await expect(snippet).toContainText('/themes/brutalist.css');
    await expect(snippet).toContainText('data-theme="brutalist"');

    const brutalistStyles = await page.evaluate(() => {
      const stageEl = document.getElementById('theme-stage');
      const btn = stageEl?.querySelector('button');
      const card = stageEl?.querySelector('layout-card');
      return {
        stageBg: stageEl ? getComputedStyle(stageEl).backgroundColor : '',
        btnRadius: btn ? getComputedStyle(btn).borderRadius : '',
        cardRadius: card ? getComputedStyle(card).borderRadius : '',
        bgVar: stageEl ? getComputedStyle(stageEl).getPropertyValue('--color-background').trim() : '',
      };
    });
    expect(brutalistStyles.btnRadius).toBe('0px');
    expect(brutalistStyles.cardRadius).toBe('0px');
    expect(brutalistStyles.stageBg).not.toBe(baseline.stageBg);
    expect(brutalistStyles.bgVar).toBeTruthy();

    // 2. Select pack theme: kawaii -> loads /cdn/packs/kawaii.full.css
    await brandSelect.selectOption('kawaii');
    await expect(stage).toHaveAttribute('data-theme', 'kawaii');
    await expect(page.locator('link[rel="stylesheet"][href="/cdn/packs/kawaii.full.css"]')).toHaveAttribute(
      'data-vb-theme-state',
      'ready',
    );
    await expect(snippet).toContainText('/packs/kawaii.full.css');
    await expect(snippet).toContainText('data-theme="kawaii"');

    const kawaiiStyles = await page.evaluate(() => {
      const stageEl = document.getElementById('theme-stage');
      const btn = stageEl?.querySelector('button');
      return {
        stageBg: stageEl ? getComputedStyle(stageEl).backgroundColor : '',
        btnRadius: btn ? getComputedStyle(btn).borderRadius : '',
      };
    });
    expect(kawaiiStyles.btnRadius).not.toBe('0px');
    expect(kawaiiStyles.stageBg).not.toBe(brutalistStyles.stageBg);

    // 3. Click directory "Try in Stage" button for nord -> loads /cdn/themes/nord.css
    await page.locator('button[data-preview-theme="nord"]').click();
    await expect(brandSelect).toHaveValue('nord');
    await expect(stage).toHaveAttribute('data-theme', 'nord');
    await expect(page.locator('link[rel="stylesheet"][href="/cdn/themes/nord.css"]')).toHaveAttribute(
      'data-vb-theme-state',
      'ready',
    );
    await expect(snippet).toContainText('/themes/nord.css');

    // 4. Compose Accent (forest) + Mode (dark) + A11y (a11y-high-contrast) without mutating <html>
    await brandSelect.selectOption('modern');
    await accentSelect.selectOption('forest');
    await modeSelect.selectOption('dark');
    await page.locator('#theme-stage-controls input[name="a11y"][value="a11y-high-contrast"]').check();

    await expect(stage).toHaveAttribute('data-theme', 'modern a11y-high-contrast');
    await expect(stage).toHaveAttribute('data-accent', 'forest');
    await expect(stage).toHaveAttribute('data-mode', 'dark');
    await expect(snippet).toContainText('data-theme="modern a11y-high-contrast"');
    await expect(snippet).toContainText('data-accent="forest"');
    await expect(snippet).toContainText('data-mode="dark"');

    const rootAfterStage = await page.evaluate(() => ({
      rootTheme: document.documentElement.getAttribute('data-theme'),
      rootAccent: document.documentElement.getAttribute('data-accent'),
      rootMode: document.documentElement.getAttribute('data-mode'),
    }));
    expect(rootAfterStage).toEqual({
      rootTheme: baseline.rootTheme,
      rootAccent: baseline.rootAccent,
      rootMode: baseline.rootMode,
    });

    // 5. Reset restores #theme-stage to clean default
    await resetBtn.click();
    await expect(brandSelect).toHaveValue('default');
    await expect(accentSelect).toHaveValue('default');
    await expect(modeSelect).toHaveValue('auto');
    await expect(stage).not.toHaveAttribute('data-theme');
    await expect(stage).not.toHaveAttribute('data-accent');
    await expect(stage).not.toHaveAttribute('data-mode');
    await expect(snippet).not.toContainText('data-theme=');
    await expect(snippet).not.toContainText('data-accent=');
    await expect(snippet).not.toContainText('data-mode=');

    expect(errors).toEqual([]);
  });
});
