import { test, expect } from 'playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const VB_CHECK = resolve(ROOT, 'bin/vb-check.js');

const DOGFOOD_FILES = [
  'demos/labs/vb-tune/landing.html',
  'demos/labs/vb-tune/bg-hero.html',
  'demos/labs/vb-tune/editorial.html',
];

/**
 * Set a Shadow DOM `<input type="range">` or `<input type="color">` value and
 * emit `input` so `vb-tune` applies it live.
 *
 * @param {import('playwright/test').Locator} locator
 * @param {string} value
 */
async function setInputValue(locator, value) {
  await locator.evaluate((el, next) => {
    const input = /** @type {HTMLInputElement} */ (el);
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

/**
 * Collect console errors and uncaught page errors for a Playwright page.
 *
 * @param {import('playwright/test').Page} page
 */
function trackErrors(page) {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  return errors;
}

/**
 * Intercept unpkg `bg-wc` module so `bg-hero.html` degrades deterministically
 * offline / in headless Chromium without noisy external network failures.
 *
 * @param {import('playwright/test').Page} page
 */
async function stubBgWc(page) {
  await page.route('https://unpkg.com/@profpowell/bg-wc**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/javascript; charset=utf-8',
      body: 'if (!customElements.get("bg-wc")) customElements.define("bg-wc", class extends HTMLElement {});',
    }),
  );
}

/**
 * Wait until `<vb-tune-panel>` has mounted and rendered its controls.
 *
 * @param {import('playwright/test').Page} page
 */
async function waitForPanel(page) {
  const panel = page.locator('vb-tune-panel');
  await expect(panel).toHaveCount(1);
  await expect(panel.locator('.panel')).toBeVisible();
  return panel;
}

/**
 * Assert the floating panel stays cleanly within the current viewport bounds.
 *
 * @param {import('playwright/test').Page} page
 */
async function expectPanelWithinViewport(page) {
  const metrics = await page.evaluate(() => {
    const host = document.querySelector('vb-tune-panel');
    const box = host?.shadowRoot?.querySelector('.panel')?.getBoundingClientRect();
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      box: box ? { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height } : null,
    };
  });
  expect(metrics.box).not.toBeNull();
  expect(metrics.box.left).toBeGreaterThanOrEqual(0);
  expect(metrics.box.top).toBeGreaterThanOrEqual(0);
  expect(metrics.box.right).toBeLessThanOrEqual(metrics.vw + 1);
  expect(metrics.box.bottom).toBeLessThanOrEqual(metrics.vh + 1);
}

test.describe('vb-tune live dogfood workflow', () => {
  test('landing.html: mounts controls, tunes tokens & layout attrs live, emits clean patch, and resets', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/demos/labs/vb-tune/landing.html');
    const panel = await waitForPanel(page);
    await expectPanelWithinViewport(page);

    // Exact expected controls & auto-resolved types (4 range tokens + 4 select attrs)
    await expect(panel.locator('.row')).toHaveCount(8);
    await expect(panel.locator('input[type="range"]')).toHaveCount(4);
    await expect(panel.locator('select')).toHaveCount(4);
    await expect(panel.locator('.row-warn')).toHaveCount(0);

    // Verify initial parsed values match VB stylesheet defaults (not clamped to min)
    await expect(panel.locator('input[type="range"][aria-label="--hue-primary"]')).toHaveValue('260');
    await expect(panel.locator('input[type="range"][aria-label="--chroma-primary"]')).toHaveValue('0.2');
    await expect(panel.locator('input[type="range"][aria-label="--size-unit"]')).toHaveValue('0.25');
    await expect(panel.locator('input[type="range"][aria-label="--radius-m"]')).toHaveValue('8');
    await expect(panel.locator('select[aria-label="main data-layout-gap"]')).toHaveValue('xl');
    await expect(panel.locator('select[aria-label="section.hero data-layout-max"]')).toHaveValue('normal');
    await expect(panel.locator('select[aria-label="section.features data-layout-min"]')).toHaveValue('m');
    await expect(panel.locator('select[aria-label="section.cta data-canvas"]')).toHaveValue('__vb_tune_bare__');

    // Per-row reset buttons start hidden until a control is modified
    await expect(panel.locator('button.row-reset[aria-label="Reset --radius-m"]')).toBeHidden();
    await expect(panel.locator('button.row-reset[aria-label="Reset --hue-primary"]')).toBeHidden();
    await expect(panel.locator('button.row-reset[aria-label="Reset section.cta data-canvas"]')).toBeHidden();

    // Capture baseline computed styles
    const before = await page.evaluate(() => ({
      cardRadius: getComputedStyle(document.querySelector('.feature-card')).borderRadius,
      mainGap: parseFloat(getComputedStyle(document.querySelector('main')).rowGap),
      heroMax: parseFloat(getComputedStyle(document.querySelector('section.hero')).maxInlineSize),
      ctaShadow: getComputedStyle(document.querySelector('section.cta')).boxShadow,
    }));

    // Tune tokens and attributes directly through Shadow DOM controls
    await setInputValue(panel.locator('input[type="range"][aria-label="--hue-primary"]'), '150');
    await setInputValue(panel.locator('input[type="range"][aria-label="--size-unit"]'), '0.35');
    await setInputValue(panel.locator('input[type="range"][aria-label="--radius-m"]'), '16');
    await panel.locator('select[aria-label="main data-layout-gap"]').selectOption('2xl');
    await panel.locator('select[aria-label="section.hero data-layout-max"]').selectOption('wide');
    await panel.locator('select[aria-label="section.features data-layout-min"]').selectOption('l');
    await panel.locator('select[aria-label="section.cta data-canvas"]').selectOption('elevated');

    // Verify immediate DOM and real computed CSS changes
    const after = await page.evaluate(() => ({
      hueInline: document.documentElement.style.getPropertyValue('--hue-primary').trim(),
      unitInline: document.documentElement.style.getPropertyValue('--size-unit').trim(),
      radiusInline: document.documentElement.style.getPropertyValue('--radius-m').trim(),
      mainGapAttr: document.querySelector('main')?.getAttribute('data-layout-gap'),
      heroMaxAttr: document.querySelector('section.hero')?.getAttribute('data-layout-max'),
      featuresMinAttr: document.querySelector('section.features')?.getAttribute('data-layout-min'),
      ctaCanvasAttr: document.querySelector('section.cta')?.getAttribute('data-canvas'),
      cardRadius: getComputedStyle(document.querySelector('.feature-card')).borderRadius,
      mainGap: parseFloat(getComputedStyle(document.querySelector('main')).rowGap),
      heroMax: parseFloat(getComputedStyle(document.querySelector('section.hero')).maxInlineSize),
    }));

    expect(after.hueInline).toBe('150');
    expect(after.unitInline).toBe('0.35rem');
    expect(after.radiusInline).toBe('16px');
    expect(after.mainGapAttr).toBe('2xl');
    expect(after.heroMaxAttr).toBe('wide');
    expect(after.featuresMinAttr).toBe('l');
    expect(after.ctaCanvasAttr).toBe('elevated');
    expect(after.cardRadius).toBe('16px');
    expect(after.mainGap).toBeGreaterThan(before.mainGap);
    expect(after.heroMax).toBeGreaterThan(before.heroMax);

    // Per-row reset (↺) resets ONLY the clicked control while leaving others modified
    const radiusReset = panel.locator('button.row-reset[aria-label="Reset --radius-m"]');
    const hueReset = panel.locator('button.row-reset[aria-label="Reset --hue-primary"]');
    const chromaReset = panel.locator('button.row-reset[aria-label="Reset --chroma-primary"]');
    const ctaReset = panel.locator('button.row-reset[aria-label="Reset section.cta data-canvas"]');
    await expect(radiusReset).toBeVisible();
    await expect(hueReset).toBeVisible();
    await expect(chromaReset).toBeHidden();
    await expect(ctaReset).toBeVisible();

    await radiusReset.click();
    await expect(radiusReset).toBeHidden();
    await expect(hueReset).toBeVisible();
    await expect(panel.locator('input[type="range"][aria-label="--radius-m"]')).toHaveValue('8');
    const afterSingleTokenReset = await page.evaluate(() => ({
      radiusInline: document.documentElement.style.getPropertyValue('--radius-m'),
      hueInline: document.documentElement.style.getPropertyValue('--hue-primary').trim(),
      cardRadius: getComputedStyle(document.querySelector('.feature-card')).borderRadius,
    }));
    expect(afterSingleTokenReset.radiusInline).toBe('');
    expect(afterSingleTokenReset.hueInline).toBe('150');
    expect(afterSingleTokenReset.cardRadius).toBe(before.cardRadius);

    await ctaReset.click();
    await expect(ctaReset).toBeHidden();
    expect(await page.evaluate(() => document.querySelector('section.cta')?.getAttribute('data-canvas'))).toBe('');
    expect(await page.evaluate(() => document.querySelector('main')?.getAttribute('data-layout-gap'))).toBe('2xl');

    // Re-apply --radius-m and section.cta data-canvas for full patch + CSS/JSON toggle assertions
    await setInputValue(panel.locator('input[type="range"][aria-label="--radius-m"]'), '16');
    await panel.locator('select[aria-label="section.cta data-canvas"]').selectOption('elevated');

    // Verify JSON / CSS preview & copy mode toggle
    const copyBtn = panel.locator('button.primary');
    const jsonToggle = panel.locator('.format-toggle button[data-format="json"]');
    const cssToggle = panel.locator('.format-toggle button[data-format="css"]');
    await expect(copyBtn).toHaveText('Copy JSON');
    await expect(jsonToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(cssToggle).toHaveAttribute('aria-pressed', 'false');

    await panel.locator('details.preview summary').click();
    await expect(panel.locator('pre.json')).toContainText('"--hue-primary"');

    await cssToggle.click();
    await expect(copyBtn).toHaveText('Copy CSS');
    await expect(cssToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('details.preview summary')).toHaveText('Patch CSS');
    const cssPreview = await panel.locator('pre.json').textContent();
    expect(cssPreview).toContain(':root {');
    expect(cssPreview).toContain('--hue-primary: 150;');
    expect(cssPreview).toContain('--radius-m: 16px;');
    expect(cssPreview).toContain('/* HTML attributes:');
    expect(cssPreview).toContain('main: data-layout-gap="2xl"');

    // Even in CSS copy mode, vb-tune:apply & window.__vbTunePatch ALWAYS emit structured JSON
    const appliedInCssMode = await page.evaluate(() => {
      return new Promise((resolveEvent) => {
        const host = document.querySelector('vb-tune-panel');
        host.addEventListener('vb-tune:apply', (e) => resolveEvent(/** @type {CustomEvent} */ (e).detail), { once: true });
        /** @type {HTMLButtonElement} */ (host.shadowRoot.querySelector('button.primary')).click();
      });
    });

    await jsonToggle.click();
    await expect(copyBtn).toHaveText('Copy JSON');
    await expect(panel.locator('details.preview summary')).toHaveText('Patch JSON');

    // Click Copy JSON and inspect vb-tune:apply event + window.__vbTunePatch
    const applied = await page.evaluate(() => {
      return new Promise((resolveEvent) => {
        const host = document.querySelector('vb-tune-panel');
        host.addEventListener('vb-tune:apply', (e) => resolveEvent(/** @type {CustomEvent} */ (e).detail), { once: true });
        /** @type {HTMLButtonElement} */ (host.shadowRoot.querySelector('button.primary')).click();
      });
    });

    const patch = await page.evaluate(() => window.__vbTunePatch);
    expect(appliedInCssMode).toEqual({ patch });
    expect(applied).toEqual({ patch });
    expect(patch.tokens).toEqual([
      { name: '--hue-primary', from: '260', to: '150' },
      { name: '--size-unit', from: '0.25rem', to: '0.35rem' },
      { name: '--radius-m', from: '8px', to: '16px' },
    ]);
    expect(patch.attrs).toEqual([
      { selector: 'main', name: 'data-layout-gap', from: 'xl', to: '2xl' },
      { selector: 'section.hero', name: 'data-layout-max', from: 'normal', to: 'wide' },
      { selector: 'section.features', name: 'data-layout-min', from: 'm', to: 'l' },
      { selector: 'section.cta', name: 'data-canvas', from: '', to: 'elevated' },
    ]);

    // Click Reset and verify exact restoration + inline style cleanup
    await panel.locator('footer.actions button', { hasText: 'Reset' }).click();

    const resetState = await page.evaluate(() => ({
      hueInline: document.documentElement.style.getPropertyValue('--hue-primary'),
      unitInline: document.documentElement.style.getPropertyValue('--size-unit'),
      radiusInline: document.documentElement.style.getPropertyValue('--radius-m'),
      mainGapAttr: document.querySelector('main')?.getAttribute('data-layout-gap'),
      heroMaxAttr: document.querySelector('section.hero')?.getAttribute('data-layout-max'),
      featuresMinAttr: document.querySelector('section.features')?.getAttribute('data-layout-min'),
      ctaCanvasAttr: document.querySelector('section.cta')?.getAttribute('data-canvas'),
      cardRadius: getComputedStyle(document.querySelector('.feature-card')).borderRadius,
      patch: window.__vbTunePatch,
    }));

    expect(resetState.hueInline).toBe('');
    expect(resetState.unitInline).toBe('');
    expect(resetState.radiusInline).toBe('');
    expect(resetState.mainGapAttr).toBe('xl');
    expect(resetState.heroMaxAttr).toBe('normal');
    expect(resetState.featuresMinAttr).toBe('m');
    expect(resetState.ctaCanvasAttr).toBe('');
    expect(resetState.cardRadius).toBe(before.cardRadius);
    expect(resetState.patch).toEqual({ tokens: [], attrs: [] });
    expect(errors).toEqual([]);
  });

  test('bg-hero.html: resolves range, select (easing), color, and checkbox controls cleanly', async ({ page }) => {
    const errors = trackErrors(page);
    await stubBgWc(page);
    await page.goto('/demos/labs/vb-tune/bg-hero.html');
    const panel = await waitForPanel(page);
    await expectPanelWithinViewport(page);

    // 8 tokens (6 range + 1 select + 1 color) + 4 attrs (3 select + 1 checkbox) = 12 rows
    await expect(panel.locator('.row')).toHaveCount(12);
    await expect(panel.locator('input[type="range"]')).toHaveCount(6);
    await expect(panel.locator('input[type="color"]')).toHaveCount(1);
    await expect(panel.locator('input[type="checkbox"]')).toHaveCount(1);
    await expect(panel.locator('select')).toHaveCount(4);
    await expect(panel.locator('.row-warn')).toHaveCount(0);

    // Easing select MUST auto-match var(--ease-3) instead of creating a raw cubic-bezier option
    const easeSelect = panel.locator('select[aria-label="--ease-default"]');
    await expect(easeSelect).toHaveValue('var(--ease-3)');
    await expect(easeSelect.locator('option')).toHaveCount(5);

    // Shape depth & duration start at VB defaults, and color swatch resolves OKLCH to true hex
    await expect(panel.locator('input[type="range"][aria-label="--shape-depth"]')).toHaveValue('48');
    await expect(panel.locator('input[type="range"][aria-label="--duration-normal"]')).toHaveValue('200');
    const colorInput = panel.locator('input[type="color"][aria-label="--color-secondary"]');
    const colorFormatBtn = panel.locator('button.color-format-btn[aria-label="Color format for --color-secondary"]');
    await expect(colorInput).toHaveValue('#147175');
    await expect(colorFormatBtn).toHaveText('OKLCH');

    const before = await page.evaluate(() => ({
      heroPadding: parseFloat(getComputedStyle(document.querySelector('section.hero')).paddingTop),
      heroAlign: getComputedStyle(document.querySelector('section.hero')).textAlign,
      copyAlign: getComputedStyle(document.querySelector('article.hero-copy')).alignItems,
      actionsGap: parseFloat(getComputedStyle(document.querySelector('nav.hero-actions')).columnGap),
      shapePadding: parseFloat(getComputedStyle(document.querySelector('bg-wc')).paddingBottom),
    }));

    // Live-tune across all 4 control types: range, select, color, checkbox
    await setInputValue(panel.locator('input[type="range"][aria-label="--hue-primary"]'), '310');
    await setInputValue(panel.locator('input[type="range"][aria-label="--shape-depth"]'), '80');
    await setInputValue(panel.locator('input[type="range"][aria-label="--duration-normal"]'), '350');
    await easeSelect.selectOption('var(--ease-elastic-1)');
    await setInputValue(panel.locator('input[type="color"][aria-label="--color-secondary"]'), '#10b981');
    await panel.locator('select[aria-label="section.hero data-layout-padding"]').selectOption('xl');
    await panel.locator('input[type="checkbox"][aria-label="section.hero data-layout-centered"]').check();
    await panel.locator('select[aria-label="article.hero-copy data-layout-align"]').selectOption('center');
    await panel.locator('select[aria-label="nav.hero-actions data-layout-gap"]').selectOption('xl');

    const after = await page.evaluate(() => ({
      heroPadding: parseFloat(getComputedStyle(document.querySelector('section.hero')).paddingTop),
      heroAlign: getComputedStyle(document.querySelector('section.hero')).textAlign,
      copyAlign: getComputedStyle(document.querySelector('article.hero-copy')).alignItems,
      actionsGap: parseFloat(getComputedStyle(document.querySelector('nav.hero-actions')).columnGap),
      shapePadding: parseFloat(getComputedStyle(document.querySelector('bg-wc')).paddingBottom),
      easeInline: document.documentElement.style.getPropertyValue('--ease-default').trim(),
      colorInline: document.documentElement.style.getPropertyValue('--color-secondary').trim(),
      centeredAttr: document.querySelector('section.hero')?.hasAttribute('data-layout-centered'),
    }));

    expect(after.heroPadding).toBeGreaterThan(before.heroPadding);
    expect(after.heroAlign).toBe('center');
    expect(after.copyAlign).toBe('center');
    expect(after.actionsGap).toBeGreaterThan(before.actionsGap);
    expect(after.shapePadding).toBeGreaterThan(before.shapePadding);
    expect(after.easeInline).toBe('var(--ease-elastic-1)');
    expect(after.colorInline).toBe('oklch(69.6% 0.149 162.5)');
    expect(after.centeredAttr).toBe(true);

    // Toggle color output between OKLCH and Hex cleanly
    await colorFormatBtn.click();
    await expect(colorFormatBtn).toHaveText('Hex');
    expect(
      await page.evaluate(() => document.documentElement.style.getPropertyValue('--color-secondary').trim()),
    ).toBe('#10b981');
    await colorFormatBtn.click();
    await expect(colorFormatBtn).toHaveText('OKLCH');
    expect(
      await page.evaluate(() => document.documentElement.style.getPropertyValue('--color-secondary').trim()),
    ).toBe('oklch(69.6% 0.149 162.5)');

    // Click Copy JSON and verify clean semantic values (no raw cubic-bezier, OKLCH color)
    await panel.locator('button.primary').click();
    const patch = await page.evaluate(() => window.__vbTunePatch);
    expect(patch.tokens).toEqual([
      { name: '--hue-primary', from: '260', to: '310' },
      { name: '--shape-depth', from: '48px', to: '80px' },
      { name: '--duration-normal', from: '200ms', to: '350ms' },
      { name: '--ease-default', from: 'var(--ease-3)', to: 'var(--ease-elastic-1)' },
      {
        name: '--color-secondary',
        from: expect.any(String),
        to: 'oklch(69.6% 0.149 162.5)',
      },
    ]);
    expect(patch.attrs).toEqual([
      { selector: 'section.hero', name: 'data-layout-padding', from: 'l', to: 'xl' },
      { selector: 'section.hero', name: 'data-layout-centered', from: false, to: true },
      { selector: 'article.hero-copy', name: 'data-layout-align', from: 'start', to: 'center' },
      { selector: 'nav.hero-actions', name: 'data-layout-gap', from: 'm', to: 'xl' },
    ]);

    // Reset restores every modified token & attribute cleanly
    await panel.locator('footer.actions button', { hasText: 'Reset' }).click();
    const reset = await page.evaluate(() => ({
      easeInline: document.documentElement.style.getPropertyValue('--ease-default'),
      shapeInline: document.documentElement.style.getPropertyValue('--shape-depth'),
      colorInline: document.documentElement.style.getPropertyValue('--color-secondary'),
      centered: document.querySelector('section.hero')?.hasAttribute('data-layout-centered'),
      padding: document.querySelector('section.hero')?.getAttribute('data-layout-padding'),
      copyAlign: document.querySelector('article.hero-copy')?.getAttribute('data-layout-align'),
      actionsGap: document.querySelector('nav.hero-actions')?.getAttribute('data-layout-gap'),
      patch: window.__vbTunePatch,
    }));
    expect(reset).toEqual({
      easeInline: '',
      shapeInline: '',
      colorInline: '',
      centered: false,
      padding: 'l',
      copyAlign: 'start',
      actionsGap: 'm',
      patch: { tokens: [], attrs: [] },
    });
    expect(errors).toEqual([]);
  });

  test('editorial.html: parses data-fluid clamp() tokens accurately, tunes layout, and resets', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/demos/labs/vb-tune/editorial.html');
    const panel = await waitForPanel(page);
    await expectPanelWithinViewport(page);

    // 4 range tokens + 4 select attrs = 8 rows
    await expect(panel.locator('.row')).toHaveCount(8);
    await expect(panel.locator('input[type="range"]')).toHaveCount(4);
    await expect(panel.locator('select')).toHaveCount(4);
    await expect(panel.locator('.row-warn')).toHaveCount(0);

    // With data-fluid active, --size-unit and --measure-normal are clamp(...) expressions.
    // The slider MUST resolve their current computed value (between min and max of the clamp),
    // NOT fall back blindly to the range minimum (0.15 / 40)!
    const initialSizeUnit = Number.parseFloat(
      await panel.locator('input[type="range"][aria-label="--size-unit"]').inputValue(),
    );
    const initialMeasure = Number.parseFloat(
      await panel.locator('input[type="range"][aria-label="--measure-normal"]').inputValue(),
    );
    expect(initialSizeUnit).toBeGreaterThanOrEqual(0.22);
    expect(initialSizeUnit).toBeLessThanOrEqual(0.28);
    expect(initialMeasure).toBeGreaterThanOrEqual(54);
    expect(initialMeasure).toBeLessThanOrEqual(71);

    // Ensure long clamp(...) values do not squash token labels in .row-head
    const labelWidths = await page.evaluate(() => {
      const host = document.querySelector('vb-tune-panel');
      return Array.from(host.shadowRoot.querySelectorAll('.row-label')).map((el) => el.getBoundingClientRect().width);
    });
    for (const width of labelWidths) {
      expect(width).toBeGreaterThanOrEqual(70);
    }

    await expect(panel.locator('input[type="range"][aria-label="--chroma-surface-tint"]')).toHaveValue('0.02');

    const before = await page.evaluate(() => ({
      mainGap: parseFloat(getComputedStyle(document.querySelector('main')).rowGap),
      tocBasis: parseFloat(getComputedStyle(document.querySelector('nav.toc')).flexBasis),
      articleMax: parseFloat(getComputedStyle(document.querySelector('article')).maxInlineSize),
      articleMeasureVar: getComputedStyle(document.querySelector('article')).getPropertyValue('--_measure').trim(),
      asideRadius: getComputedStyle(document.querySelector('aside.callout')).borderRadius,
      vw: window.innerWidth,
    }));

    // Live-tune tokens and attributes
    await setInputValue(panel.locator('input[type="range"][aria-label="--size-unit"]'), '0.35');
    await setInputValue(panel.locator('input[type="range"][aria-label="--sidebar-width"]'), '22');
    await setInputValue(panel.locator('input[type="range"][aria-label="--chroma-surface-tint"]'), '0.06');
    await panel.locator('select[aria-label="main data-layout-gap"]').selectOption('2xl');
    await panel.locator('select[aria-label="main data-layout-sidebar-width"]').selectOption('wide');
    await panel.locator('select[aria-label="article data-layout-measure"]').selectOption('narrow');
    await panel.locator('select[aria-label="aside data-canvas"]').selectOption('flush');

    const after = await page.evaluate(() => ({
      mainGap: parseFloat(getComputedStyle(document.querySelector('main')).rowGap),
      tocBasis: parseFloat(getComputedStyle(document.querySelector('nav.toc')).flexBasis),
      articleMax: parseFloat(getComputedStyle(document.querySelector('article')).maxInlineSize),
      articleMeasureVar: getComputedStyle(document.querySelector('article')).getPropertyValue('--_measure').trim(),
      asideRadius: getComputedStyle(document.querySelector('aside.callout')).borderRadius,
      sidebarInline: document.documentElement.style.getPropertyValue('--sidebar-width').trim(),
    }));

    expect(after.mainGap).toBeGreaterThan(before.mainGap);
    expect(after.tocBasis).toBeGreaterThan(before.tocBasis);
    expect(after.articleMeasureVar).toBe('45ch');
    if (before.vw >= 768) {
      expect(after.articleMax).toBeLessThan(before.articleMax);
    }
    expect(after.asideRadius).toBe('0px');
    expect(after.sidebarInline).toBe('22rem');

    await panel.locator('button.primary').click();
    const patch = await page.evaluate(() => window.__vbTunePatch);
    expect(patch.tokens).toHaveLength(3);
    expect(patch.tokens[0]).toMatchObject({ name: '--size-unit', to: '0.35rem' });
    expect(patch.tokens[1]).toMatchObject({ name: '--sidebar-width', to: '22rem' });
    expect(['', '16rem', '256px']).toContain(patch.tokens[1].from);
    expect(patch.tokens[2]).toEqual({ name: '--chroma-surface-tint', from: '0.02', to: '0.06' });
    expect(patch.attrs).toEqual([
      { selector: 'main', name: 'data-layout-gap', from: 'xl', to: '2xl' },
      { selector: 'main', name: 'data-layout-sidebar-width', from: 'normal', to: 'wide' },
      { selector: 'article', name: 'data-layout-measure', from: 'normal', to: 'narrow' },
      { selector: 'aside', name: 'data-canvas', from: '', to: 'flush' },
    ]);

    // Reset restores clamp() tokens via removeProperty and restores all attrs
    await panel.locator('footer.actions button', { hasText: 'Reset' }).click();
    const reset = await page.evaluate(() => ({
      unitInline: document.documentElement.style.getPropertyValue('--size-unit'),
      tintInline: document.documentElement.style.getPropertyValue('--chroma-surface-tint'),
      gapAttr: document.querySelector('main')?.getAttribute('data-layout-gap'),
      sidebarAttr: document.querySelector('main')?.getAttribute('data-layout-sidebar-width'),
      measureAttr: document.querySelector('article')?.getAttribute('data-layout-measure'),
      canvasAttr: document.querySelector('aside')?.getAttribute('data-canvas'),
      patch: window.__vbTunePatch,
    }));
    expect(reset).toEqual({
      unitInline: '',
      tintInline: '',
      gapAttr: 'xl',
      sidebarAttr: 'normal',
      measureAttr: 'normal',
      canvasAttr: '',
      patch: { tokens: [], attrs: [] },
    });
    expect(errors).toEqual([]);
  });

  test('vb-check flags ONLY vb/no-vb-tune on all 3 dogfood pages and passes with 0 errors once stripped', () => {
    // 1. Live dogfood pages: ONLY vb/no-vb-tune
    let rawJson = '';
    try {
      execFileSync(process.execPath, [VB_CHECK, '--json', ...DOGFOOD_FILES.map((f) => resolve(ROOT, f))], {
        encoding: 'utf8',
      });
    } catch (err) {
      rawJson = /** @type {{ stdout?: string }} */ (err).stdout ?? '';
    }
    const beforeReport = JSON.parse(rawJson);
    expect(beforeReport.errors).toBe(3);
    expect(beforeReport.warnings).toBe(0);
    for (const fileResult of beforeReport.files) {
      expect(fileResult.messages.map((m) => m.rule)).toEqual(['vb/no-vb-tune']);
    }

    // 2. Strip the single vb-tune <script> tag into temp copies: 0 errors, 0 warnings
    const tmpDir = mkdtempSync(join(tmpdir(), 'vb-tune-clean-'));
    try {
      const cleanedFiles = DOGFOOD_FILES.map((relPath) => {
        const html = readFileSync(resolve(ROOT, relPath), 'utf8');
        const stripped = html.replace(
          /\s*<script\b[^>]*src=["'][^"']*vb-tune\.js["'][^>]*><\/script>/i,
          '',
        );
        expect(stripped).not.toBe(html);
        const outFile = join(tmpDir, relPath.split('/').pop());
        writeFileSync(outFile, stripped, 'utf8');
        return outFile;
      });

      const afterStdout = execFileSync(process.execPath, [VB_CHECK, '--json', ...cleanedFiles], {
        encoding: 'utf8',
      });
      const afterReport = JSON.parse(afterStdout);
      expect(afterReport.errors).toBe(0);
      expect(afterReport.warnings).toBe(0);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
