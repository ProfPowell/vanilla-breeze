/**
 * topic-map Web Component Behavior Tests
 *
 * Tests SKOS vocabulary + pages.json tree rendering, transitive concept
 * counts, uncategorized fallback, expand-all attribute behavior, in-memory
 * .data property updates, and fetch error states.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/topic-map.html';

const MOCK_VOCAB = {
  'skos:hasTopConcept': ['architecture'],
  concepts: [
    { '@id': 'architecture', 'skos:prefLabel': 'Architecture', 'skos:narrower': ['components'] },
    { '@id': 'components', 'skos:prefLabel': 'Components', 'skos:broader': 'architecture', 'skos:narrower': ['forms'] },
    { '@id': 'forms', 'skos:prefLabel': 'Forms', 'skos:broader': 'components' },
  ],
};

const MOCK_PAGES = {
  pages: [
    { url: '/arch/', title: 'Architecture Overview', concepts: ['architecture'] },
    { url: '/comp/', title: 'Component Guide', concepts: ['components'] },
    { url: '/forms/', title: 'Form Controls', concepts: ['forms'] },
    { url: '/misc/', title: 'Unknown Concept Page', concepts: ['not-in-vocab'] },
    { url: '/untagged/', title: 'Untagged Page', concepts: [] },
  ],
};

test.describe('topic-map', () => {
  test('upgrades cleanly and builds nested SKOS tree with transitive counts and Uncategorized bucket', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.route('**/pages.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_PAGES) })
    );
    await page.route('**/vocabulary.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_VOCAB) })
    );

    await page.goto(DEMO);
    await page.waitForSelector('topic-map[data-upgraded]');

    const map = page.locator('topic-map').first();
    await expect(map.locator('.topic-map-heading')).toContainText('Topics');
    await expect(map.locator('.topic-map-heading')).toContainText('5 pages');

    const archNode = map.locator('details[data-topic-node="architecture"]');
    const compNode = map.locator('details[data-topic-node="components"]');
    const formsNode = map.locator('details[data-topic-node="forms"]');
    const uncatNode = map.locator('details[data-topic-node="__uncategorized"]');

    // Transitive totals: architecture = 3 (1+1+1), components = 2 (1+1), forms = 1, uncategorized = 2
    await expect(archNode.locator(':scope > summary > .topic-name')).toHaveText('Architecture');
    await expect(archNode.locator(':scope > p.topic-link > a')).toHaveAttribute('href', '/topics/architecture/');
    await expect(archNode.locator(':scope > summary > .topic-count')).toHaveText('3 pages');
    await expect(compNode.locator(':scope > summary > .topic-count')).toHaveText('2 pages');
    await expect(formsNode.locator(':scope > summary > .topic-count')).toHaveText('1 page');
    await expect(uncatNode.locator(':scope > summary > .topic-count')).toHaveText('2 pages');
    await expect(uncatNode.locator('ul.topic-pages > li')).toHaveCount(2);

    expect(errors).toEqual([]);
  });

  test('opens only top-level concepts by default and opens all levels with expand-all', async ({ page }) => {
    await page.route('**/pages.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_PAGES) })
    );
    await page.route('**/vocabulary.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_VOCAB) })
    );

    await page.goto(DEMO);
    await page.waitForSelector('topic-map[data-upgraded]');

    const defaultMap = page.locator('topic-map').nth(0);
    await expect(defaultMap.locator('details[data-topic-node="architecture"]')).toHaveAttribute('open', '');
    await expect(defaultMap.locator('details[data-topic-node="components"]')).not.toHaveAttribute('open');
    await expect(defaultMap.locator('details[data-topic-node="__uncategorized"]')).not.toHaveAttribute('open');

    const expandedMap = page.locator('topic-map[expand-all]').first();
    await expect(expandedMap.locator('details[data-topic-node="architecture"]')).toHaveAttribute('open', '');
    await expect(expandedMap.locator('details[data-topic-node="components"]')).toHaveAttribute('open', '');
    await expect(expandedMap.locator('details[data-topic-node="forms"]')).toHaveAttribute('open', '');
    await expect(expandedMap.locator('details[data-topic-node="__uncategorized"]')).toHaveAttribute('open', '');
  });

  test('renders in-memory data via .data property and emits topic-map:data-changed', async ({ page }) => {
    await page.route('**/pages.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_PAGES) })
    );
    await page.route('**/vocabulary.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_VOCAB) })
    );

    await page.goto(DEMO);
    await page.waitForSelector('topic-map[data-upgraded]');

    const map = page.locator('topic-map').first();
    await expect(map.locator('details[data-topic-node="architecture"]')).toBeVisible();

    const eventPromise = map.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('topic-map:data-changed', (e) => resolve({
        source: e.detail.source,
        pageCount: e.detail.pages.length,
      }), { once: true });
    }));

    await map.evaluate((el) => {
      el.data = {
        vocabulary: {
          'skos:hasTopConcept': ['tokens'],
          concepts: [{ '@id': 'tokens', 'skos:prefLabel': 'Design Tokens' }],
        },
        pages: [{ url: '/tokens/', title: 'Color Tokens', concepts: ['tokens'] }],
      };
    });

    const detail = await eventPromise;
    expect(detail).toEqual({ source: 'property', pageCount: 1 });
    await expect(map.locator('details[data-topic-node="tokens"] > summary > .topic-name')).toHaveText('Design Tokens');
    await expect(map.locator('details[data-topic-node="tokens"] > summary > .topic-count')).toHaveText('1 page');
  });

  test('renders error notice when a data source fails to load', async ({ page }) => {
    await page.route('**/pages.json', (route) =>
      route.fulfill({ status: 500, contentType: 'text/plain', body: 'Server Error' })
    );
    await page.route('**/vocabulary.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_VOCAB) })
    );

    await page.goto(DEMO);
    await page.waitForSelector('topic-map[data-upgraded]');

    const errorEl = page.locator('topic-map').first().locator('p[data-topic-map-error]');
    await expect(errorEl).toBeVisible();
    await expect(errorEl).toHaveText('Topics could not be loaded.');
  });
});
