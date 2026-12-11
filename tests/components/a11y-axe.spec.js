/**
 * Automated WCAG 2.1 AA Accessibility Audit via @axe-core/playwright
 *
 * Audits representative interactive, form, navigation, and content demo pages
 * for `critical` and `serious` WCAG 2.0 / 2.1 A & AA violations.
 */

import { test, expect } from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Representative demo pages covering core UI categories:
 * interactive widgets, forms, navigation, layout, and content components.
 */
const AUDIT_PAGES = [
  { name: 'accordion-wc', url: '/docs/examples/demos/accordion-basic.html', waitFor: 'accordion-wc[data-upgraded]' },
  { name: 'tab-set', url: '/docs/examples/demos/tabs-basic.html', waitFor: 'tab-set[data-upgraded]' },
  { name: 'drop-down', url: '/docs/examples/demos/dropdown-basic.html', waitFor: 'drop-down[data-upgraded]' },
  { name: 'combo-box', url: '/docs/examples/demos/combobox-basic.html', waitFor: 'combo-box[data-upgraded]' },
  { name: 'data-table', url: '/docs/examples/demos/data-table-basic.html', waitFor: 'data-table[data-upgraded]' },
  { name: 'form-validation', url: '/docs/examples/demos/form-validation-pe.html', waitFor: 'form[data-validate]' },
  { name: 'nav-bar', url: '/docs/examples/demos/nav-bar-basic.html', waitFor: 'nav-bar[data-upgraded]' },
  { name: 'site-search', url: '/docs/examples/demos/site-search-basic.html', waitFor: 'site-search[data-upgraded]' },
  { name: 'page-info', url: '/docs/examples/demos/page-info-minimal.html', waitFor: 'page-info[data-upgraded]' },
  { name: 'poll-wc', url: '/docs/examples/demos/poll-wc-launch-date.html', waitFor: 'poll-wc[data-upgraded]' },
  { name: 'progress-tracker', url: '/docs/examples/demos/progress-tracker-wizard.html', waitFor: 'progress-tracker[data-upgraded]' },
  { name: 'stepper-wc', url: '/docs/examples/demos/stepper-wc-modes.html', waitFor: 'stepper-wc[data-upgraded]' },
  { name: 'glossary-wc', url: '/docs/examples/demos/glossary-wc-basic.html', waitFor: 'glossary-wc[data-upgraded]' },
  { name: 'markdown-viewer', url: '/docs/examples/demos/markdown-viewer-basic.html', waitFor: 'markdown-viewer[data-rendered]' },
];

/**
 * Format axe violations concisely for assertion failure messages.
 *
 * @param {import('axe-core').Result[]} violations
 * @returns {string}
 */
function formatViolations(violations) {
  return violations
    .map((v) => {
      const targets = v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ');
      return `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s): ${targets})`;
    })
    .join('\n');
}

test.describe('WCAG 2.1 AA Accessibility Sweep (axe-core)', () => {
  for (const entry of AUDIT_PAGES) {
    test(`${entry.name} has zero critical or serious WCAG 2.1 AA violations`, async ({ page }) => {
      await page.goto(entry.url);
      await page.waitForSelector(entry.waitFor, { timeout: 10000 });

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      const blocking = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      );

      expect(
        blocking,
        `Accessibility violations on ${entry.url}:\n${formatViolations(blocking)}`
      ).toEqual([]);
    });
  }
});
