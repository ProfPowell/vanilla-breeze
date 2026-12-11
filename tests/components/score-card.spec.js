/**
 * score-card Web Component Behavior Tests
 *
 * Tests open Shadow DOM template and parts, optional slot collapse/reveal,
 * trend and loading attribute reactivity, anchor-wrapped interactive state,
 * and reconnect idempotency.
 */

import { test, expect } from 'playwright/test';

const BASIC_DEMO = '/docs/examples/demos/score-card-basic.html';
const DASHBOARD_DEMO = '/docs/examples/demos/score-card-dashboard.html';

test.describe('score-card', () => {
  test('upgrades cleanly with open Shadow DOM, exposed parts, and slotted content', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(BASIC_DEMO);
    await page.waitForSelector('score-card[data-upgraded]');

    const card = page.locator('score-card').first();
    const shadowInfo = await card.evaluate((el) => {
      const root = el.shadowRoot;
      if (!root) return null;
      const parts = [...root.querySelectorAll('[part]')].map((n) => n.getAttribute('part'));
      const titleSlot = root.querySelector('slot[name="title"]');
      const valueSlot = root.querySelector('slot[name="value"]');
      return {
        hasRoot: true,
        parts,
        titleText: titleSlot?.assignedElements()[0]?.textContent?.trim() || '',
        valueText: valueSlot?.assignedElements()[0]?.textContent?.trim() || '',
      };
    });

    expect(shadowInfo).not.toBeNull();
    expect(shadowInfo.parts).toEqual(
      expect.arrayContaining(['card', 'title', 'value', 'change', 'sparkline', 'description', 'icon'])
    );
    expect(shadowInfo.titleText).toBe('Total Users');
    expect(shadowInfo.valueText).toBe('24,521');
    expect(errors).toEqual([]);
  });

  test('collapses empty optional slots and reveals populated optional slots', async ({ page }) => {
    await page.goto(BASIC_DEMO);
    await page.waitForSelector('score-card[data-upgraded]');

    // Minimal card has only title + value; optional slot wrappers stay display:none
    const minimal = page.locator('score-card').first();
    const minimalDisplay = await minimal.evaluate((el) => ({
      change: getComputedStyle(el.shadowRoot.querySelector('.change')).display,
      icon: getComputedStyle(el.shadowRoot.querySelector('.icon')).display,
      description: getComputedStyle(el.shadowRoot.querySelector('.description')).display,
    }));
    expect(minimalDisplay.change).toBe('none');
    expect(minimalDisplay.icon).toBe('none');
    expect(minimalDisplay.description).toBe('none');

    // Card with change + description + icon displays those slot wrappers
    const rich = page.locator('score-card', { hasText: 'MRR' }).first();
    const richDisplay = await rich.evaluate((el) => ({
      change: getComputedStyle(el.shadowRoot.querySelector('.change')).display,
      icon: getComputedStyle(el.shadowRoot.querySelector('.icon')).display,
      description: getComputedStyle(el.shadowRoot.querySelector('.description')).display,
    }));
    expect(richDisplay.change).toBe('block');
    // Grid item blockifies inline-flex -> flex in computed style
    expect(richDisplay.icon).toBe('flex');
    expect(richDisplay.description).toBe('block');

    // Dynamically slotting a description into the minimal card reveals its wrapper via slotchange
    await minimal.evaluate((el) => {
      const desc = document.createElement('span');
      desc.slot = 'description';
      desc.textContent = 'Updated dynamically';
      el.appendChild(desc);
    });
    await expect.poll(async () =>
      minimal.evaluate((el) => getComputedStyle(el.shadowRoot.querySelector('.description')).display)
    ).toBe('block');
  });

  test('updates custom states when trend and loading attributes mutate', async ({ page }) => {
    await page.goto(DASHBOARD_DEMO);
    await page.waitForSelector('score-card[data-upgraded]');

    // Interactive drill-down tile wrapped in <a href>
    const linkedCard = page.locator('a[href="#revenue"] > score-card').first();
    const isInteractive = await linkedCard.evaluate((el) => ({
      cursor: getComputedStyle(el).cursor,
      hasInteractiveState: el.matches(':state(interactive)'),
      hasTrendUp: el.matches(':state(trend-up)'),
    }));
    expect(isInteractive.cursor).toBe('pointer');
    expect(isInteractive.hasInteractiveState).toBe(true);
    expect(isInteractive.hasTrendUp).toBe(true);

    // Mutate trend attribute from up -> down
    await linkedCard.evaluate((el) => el.setAttribute('trend', 'down'));
    const afterTrend = await linkedCard.evaluate((el) => ({
      up: el.matches(':state(trend-up)'),
      down: el.matches(':state(trend-down)'),
    }));
    expect(afterTrend.up).toBe(false);
    expect(afterTrend.down).toBe(true);

    // Loading skeleton hides slotted value and reveals it when loading attribute is removed
    const loadingCard = page.locator('score-card', { hasText: 'Total Users' }).first();
    await expect(loadingCard).toHaveAttribute('loading', '');
    await expect(loadingCard).toHaveAttribute('aria-busy', 'true');
    await expect.poll(async () =>
      loadingCard.evaluate((el) => getComputedStyle(el.querySelector('[slot="value"]')).visibility)
    ).toBe('hidden');

    await loadingCard.evaluate((el) => el.removeAttribute('loading'));
    await expect(loadingCard).not.toHaveAttribute('aria-busy');
    await expect.poll(async () =>
      loadingCard.evaluate((el) => getComputedStyle(el.querySelector('[slot="value"]')).visibility)
    ).toBe('visible');
  });

  test('survives remove and reinsert without duplicating Shadow DOM', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(BASIC_DEMO);
    await page.waitForSelector('score-card[data-upgraded]');

    const card = page.locator('score-card').first();
    await card.evaluate((el) => {
      const parent = el.parentElement;
      el.remove();
      parent.appendChild(el);
    });
    await expect(card).toHaveAttribute('data-upgraded', '');

    const cardCount = await card.evaluate((el) => el.shadowRoot.querySelectorAll('.card').length);
    expect(cardCount).toBe(1);
    expect(errors).toEqual([]);
  });
});
