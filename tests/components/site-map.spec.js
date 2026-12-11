/**
 * site-map Web Component Behavior Tests
 *
 * Tests dual-mode operation: ia-tree ARIA tree enhancement, expand/collapse
 * toggles, keyboard navigation, site-map:select events, visual SVG tree mode,
 * and default nav-enhance mode (current page marking + details controls).
 */

import { test, expect } from 'playwright/test';

const BASIC_DEMO = '/docs/examples/demos/site-map-wc-basic.html';
const VISUAL_DEMO = '/docs/examples/demos/site-map-wc-keyboard.html';

test.describe('site-map', () => {
  test('ia-tree mode upgrades cleanly with tree ARIA roles, header summary, and badges', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(BASIC_DEMO);
    await page.waitForSelector('site-map[data-upgraded]');

    const map = page.locator('site-map').first();
    await expect(map.locator('.sm-title')).toHaveText('Taskflow Information Architecture');
    await expect(map.locator('.sm-summary')).toHaveText('17 pages \u00B7 3 levels deep');

    const nav = map.locator('nav.sm-tree');
    await expect(nav).toHaveAttribute('aria-label', 'Taskflow Information Architecture');
    const tree = nav.locator(':scope > ul');
    await expect(tree).toHaveAttribute('role', 'tree');
    await expect(tree).toHaveAttribute('aria-label', 'Taskflow Information Architecture');
    await expect(tree.locator('li[role="treeitem"]')).toHaveCount(17);

    // Root node has page-type badge, template badge, status dot, and aria-expanded="true"
    const rootItem = tree.locator('li[role="treeitem"]').first();
    await expect(rootItem).toHaveAttribute('aria-expanded', 'true');
    await expect(rootItem.locator(':scope > .sm-node-content .sm-badge--layout')).toHaveText('Layout');
    await expect(rootItem.locator(':scope > .sm-node-content .sm-badge--template')).toHaveText('app-shell');
    await expect(rootItem.locator(':scope > .sm-node-content .sm-status-dot')).toHaveAttribute('title', 'Live');
    await expect(rootItem.locator(':scope > .sm-node-content .sm-status-dot')).toHaveAttribute('aria-hidden', 'true');

    expect(errors).toEqual([]);
  });

  test('toggles individual branches and collapse/expand all controls', async ({ page }) => {
    await page.goto(BASIC_DEMO);
    await page.waitForSelector('site-map[data-upgraded]');

    const map = page.locator('site-map').first();
    const dashboardItem = map.locator('li[data-page-type="dashboard"]').first();
    const dashboardToggle = dashboardItem.locator(':scope > .sm-node-content > .sm-toggle');
    const dashboardList = dashboardItem.locator(':scope > ul');

    await expect(dashboardItem).toHaveAttribute('aria-expanded', 'true');
    await dashboardToggle.click();
    await expect(dashboardItem).toHaveAttribute('aria-expanded', 'false');
    await expect(dashboardList).toHaveClass(/sm-collapsed/);

    await dashboardToggle.click();
    await expect(dashboardItem).toHaveAttribute('aria-expanded', 'true');
    await expect(dashboardList).not.toHaveClass(/sm-collapsed/);

    const toggleAll = map.locator('button.sm-toggle-all');
    await expect(toggleAll).toHaveText('Collapse all');
    await toggleAll.click();
    await expect(toggleAll).toHaveText('Expand all');
    await expect(map.locator('li[aria-expanded="true"]')).toHaveCount(0);

    await toggleAll.click();
    await expect(toggleAll).toHaveText('Collapse all');
    await expect(map.locator('li[aria-expanded="false"]')).toHaveCount(0);
  });

  test('supports tree keyboard navigation and emits site-map:select on node click', async ({ page }) => {
    await page.goto(BASIC_DEMO);
    await page.waitForSelector('site-map[data-upgraded]');

    const map = page.locator('site-map').first();
    const rootItem = map.locator('nav.sm-tree > ul > li[role="treeitem"]').first();
    const dashboardItem = map.locator('li[data-page-type="dashboard"]').first();

    // Focus root and navigate down to Dashboard, collapse with ArrowLeft, re-expand with ArrowRight
    await rootItem.focus();
    await page.keyboard.press('ArrowDown');
    await expect(dashboardItem).toBeFocused();
    await expect(dashboardItem).toHaveAttribute('tabindex', '0');

    await page.keyboard.press('ArrowLeft');
    await expect(dashboardItem).toHaveAttribute('aria-expanded', 'false');

    await page.keyboard.press('ArrowRight');
    await expect(dashboardItem).toHaveAttribute('aria-expanded', 'true');

    // Intercept anchor navigation and assert site-map:select event detail
    const selectPromise = map.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('a')) e.preventDefault();
      }, { capture: true, once: true });
      el.addEventListener('site-map:select', (e) => resolve(e.detail), { once: true });
    }));

    await map.locator('a[href="/settings"]').click();
    const detail = await selectPromise;
    expect(detail).toEqual({
      href: '/settings',
      pageType: 'page',
      template: 'settings',
    });
  });

  test('renders SVG org-chart visualization in visual mode without errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(VISUAL_DEMO);
    await page.waitForSelector('site-map[data-upgraded]');

    const map = page.locator('site-map').first();
    await expect(map.locator(':scope > nav')).toHaveAttribute('aria-hidden', 'true');

    const svg = map.locator('svg[role="tree"]');
    await expect(svg).toBeVisible();
    const nodeCount = await svg.locator('[data-node-id]').count();
    expect(nodeCount).toBeGreaterThanOrEqual(8);

    expect(errors).toEqual([]);
  });

  test('nav-enhance mode marks current page, opens ancestor details, and adds expand/collapse controls', async ({ page }) => {
    await page.goto(BASIC_DEMO);
    await page.waitForSelector('site-map[data-upgraded]');

    await page.evaluate(() => {
      const el = document.createElement('site-map');
      el.id = 'nav-enhance-test';
      el.setAttribute('current', '/docs/guides/intro');
      el.innerHTML = `
        <nav aria-label="Full site map">
          <ul>
            <li>
              <details id="sec-guides">
                <summary>Guides</summary>
                <ul>
                  <li><a href="/docs/guides/intro">Intro</a></li>
                  <li><a href="/docs/guides/advanced">Advanced</a></li>
                </ul>
              </details>
            </li>
            <li>
              <details id="sec-api">
                <summary>API</summary>
                <ul>
                  <li><a href="/docs/api/tokens">Tokens</a></li>
                </ul>
              </details>
            </li>
          </ul>
        </nav>
      `;
      document.body.appendChild(el);
    });

    const enhanced = page.locator('#nav-enhance-test[data-upgraded]');
    await expect(enhanced.locator('a[href="/docs/guides/intro"]')).toHaveAttribute('aria-current', 'page');
    await expect(enhanced.locator('#sec-guides')).toHaveAttribute('open', '');
    await expect(enhanced.locator('#sec-api')).not.toHaveAttribute('open');

    const controls = enhanced.locator('nav[data-sitemap-controls]');
    await expect(controls).toHaveAttribute('aria-label', 'Sitemap controls');

    await controls.getByRole('button', { name: 'Expand all' }).click();
    await expect(enhanced.locator('#sec-api')).toHaveAttribute('open', '');

    // Collapse all closes non-current sections while keeping the current page's ancestor open
    await controls.getByRole('button', { name: 'Collapse all' }).click();
    await expect(enhanced.locator('#sec-api')).not.toHaveAttribute('open');
    await expect(enhanced.locator('#sec-guides')).toHaveAttribute('open', '');
  });
});
