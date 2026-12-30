/**
 * Intl formatting utilities & component upgrades:
 * - data-format-number="unit" (+ data-unit-display, data-sign-display, data-currency-display)
 * - time[data-format-duration] (Intl.DurationFormat + lang reaction + clone)
 * - data[data-format-list] (Intl.ListFormat + JSON arrays + separator + lang reaction)
 * - data[data-format-display] (Intl.DisplayNames + data-locale="self" autonyms + unknown fallback)
 * - textarea[data-count="words"] CJK word counting via Intl.Segmenter
 * - data-table locale-aware Intl.Collator sorting
 * - calendar-wc formatRange() span titles (no hardcoded English "to")
 * - topic-map full Intl.PluralRules category attributes
 *
 * Tests the working tree: /src/** is served from disk.
 */
import { test, expect } from 'playwright/test';
import { join } from 'node:path';

const REPO = join(import.meta.dirname, '..', '..');

async function load(page, body, { lang = 'en-US', modules = [] } = {}) {
  await page.route('**/src/**', (route) => route.fulfill({
    path: join(REPO, decodeURIComponent(new URL(route.request().url()).pathname)),
  }));
  const url = `/__intl-fmt-${Math.random().toString(36).slice(2)}.html`;
  const imports = modules.map((m) => `import '${m}';`).join('\n');
  await page.route(`**${url}`, (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
      <script type="module">${imports}\nwindow.__ready = true;</script>
      </head><body><main>${body}</main></body></html>`,
  }));
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true);
}

const NUMBER = '/src/utils/format-number-init.js';
const DURATION = '/src/utils/format-duration-init.js';
const LIST = '/src/utils/format-list-init.js';
const DISPLAY = '/src/utils/format-display-init.js';
const COUNT = '/src/utils/textarea-count-init.js';
const TABLE = '/src/web-components/data-table/logic.js';
const CALENDAR = '/src/web-components/calendar-wc/logic.js';
const TOPIC_MAP = '/src/web-components/topic-map/logic.js';

test.describe('data-format-number unit & display options', () => {
  test('formats sanctioned units, signDisplay, and currencyDisplay, and reacts to changes', async ({ page }) => {
    await load(page, `
      <data id="speed" value="120" data-format-number="unit" data-unit="kilometer-per-hour">fallback</data>
      <data id="dist" value="5" data-format-number="unit" data-unit="kilometer" data-unit-display="long" data-locale="fr">fallback</data>
      <data id="delta" value="0.142" data-format-number="percent" data-fraction-digits="1" data-sign-display="exceptZero">fallback</data>
      <data id="cur" value="10" data-format-number="currency" data-currency="EUR" data-currency-display="name">fallback</data>
      <data id="bad" value="5" data-format-number="unit">keep authored</data>`,
    { modules: [NUMBER] });

    await expect(page.locator('#speed')).toHaveText('120 km/h');
    await expect(page.locator('#dist')).toHaveText('5 kilomètres');
    await expect(page.locator('#delta')).toHaveText('+14.2%');
    await expect(page.locator('#cur')).toHaveText('10.00 euros');
    await expect(page.locator('#bad')).toHaveText('keep authored');

    // Live attribute update
    await page.locator('#speed').evaluate((el) => el.setAttribute('data-unit-display', 'long'));
    await expect(page.locator('#speed')).toHaveText('120 kilometers per hour');
  });
});

test.describe('time[data-format-duration]', () => {
  test('formats ISO 8601 durations, preserves title, reacts to lang, and ignores invalid datetime', async ({ page }) => {
    await load(page, `
      <section id="wrap" lang="en-US">
        <time id="d1" datetime="PT2H5M30S" data-format-duration="long">two hours</time>
        <time id="d2" datetime="PT5M30S" data-format-duration="digital">5m30s</time>
        <time id="bad" datetime="2026-04-10" data-format-duration>keep me</time>
      </section>`,
    { modules: [DURATION] });

    await expect(page.locator('#d1')).toHaveText('2 hours, 5 minutes, 30 seconds');
    await expect(page.locator('#d1')).toHaveAttribute('title', 'two hours');
    await expect(page.locator('#d2')).toHaveText('5:30');
    await expect(page.locator('#bad')).toHaveText('keep me');

    await page.locator('#wrap').evaluate((el) => el.setAttribute('lang', 'fr'));
    await expect(page.locator('#d1')).toHaveText(/2\s+heures, 5\s+minutes et 30\s+secondes/);
  });
});

test.describe('data[data-format-list]', () => {
  test('formats conjunction, disjunction, JSON arrays, custom separators, and lang changes', async ({ page }) => {
    await load(page, `
      <section id="wrap" lang="en-US">
        <data id="conj" value="HTML, CSS, JavaScript" data-format-list>x</data>
        <data id="disj" value="PDF, PNG, SVG" data-format-list="disjunction">x</data>
        <data id="json" value='["Portland, OR", "Austin, TX"]' data-format-list>x</data>
        <data id="sep" value="A, 1 | B, 2" data-separator="|" data-format-list="disjunction">x</data>
      </section>`,
    { modules: [LIST] });

    await expect(page.locator('#conj')).toHaveText('HTML, CSS, and JavaScript');
    await expect(page.locator('#disj')).toHaveText('PDF, PNG, or SVG');
    await expect(page.locator('#json')).toHaveText('Portland, OR and Austin, TX');
    await expect(page.locator('#sep')).toHaveText('A, 1 or B, 2');

    await page.locator('#wrap').evaluate((el) => el.setAttribute('lang', 'fr'));
    await expect(page.locator('#conj')).toHaveText('HTML, CSS et JavaScript');
    await expect(page.locator('#disj')).toHaveText('PDF, PNG ou SVG');
  });
});

test.describe('data[data-format-display]', () => {
  test('formats language, region, currency, script, autonyms (data-locale="self"), and preserves unknown codes', async ({ page }) => {
    await load(page, `
      <section id="wrap" lang="en-US">
        <data id="lang" value="ja" data-format-display="language">x</data>
        <data id="self-ja" value="ja" data-format-display="language" data-locale="self">x</data>
        <data id="self-de" value="de" data-format-display="language" data-locale="self">x</data>
        <data id="region" value="JP" data-format-display="region">x</data>
        <data id="cur" value="EUR" data-format-display="currency">x</data>
        <data id="std" value="en-US" data-format-display="language" data-language-display="standard">x</data>
        <data id="unknown" value="zzz" data-format-display="language">Unknown fallback</data>
      </section>`,
    { modules: [DISPLAY] });

    await expect(page.locator('#lang')).toHaveText('Japanese');
    await expect(page.locator('#self-ja')).toHaveText('日本語');
    await expect(page.locator('#self-de')).toHaveText('Deutsch');
    await expect(page.locator('#region')).toHaveText('Japan');
    await expect(page.locator('#cur')).toHaveText('Euro');
    await expect(page.locator('#std')).toHaveText(/^English \((United States|US)\)$/);
    await expect(page.locator('#unknown')).toHaveText('Unknown fallback');

    await page.locator('#wrap').evaluate((el) => el.setAttribute('lang', 'fr'));
    await expect(page.locator('#lang')).toHaveText('japonais');
    await expect(page.locator('#region')).toHaveText('Japon');
    // Autonym stays in its own language even when ancestor lang changes
    await expect(page.locator('#self-ja')).toHaveText('日本語');
  });
});

test.describe('Intl component upgrades', () => {
  test('textarea word counter segments unspaced Japanese text via Intl.Segmenter', async ({ page }) => {
    await load(page, `<section lang="ja">
      <label for="jp">本文</label>
      <textarea id="jp" data-count="words">日本語のテスト文章です</textarea>
    </section>`, { modules: [COUNT] });

    const text = await page.locator('#jp + .textarea-counter').textContent();
    const n = parseInt(text || '0', 10);
    expect(n).toBeGreaterThanOrEqual(4);
  });

  test('data-table string sorting follows nearest [lang] via Intl.Collator', async ({ page }) => {
    await load(page, `<section lang="sv-SE">
      <data-table>
        <table>
          <thead><tr><th data-sort="string">Stad</th></tr></thead>
          <tbody>
            <tr><td>Örebro</td></tr>
            <tr><td>Zürich</td></tr>
            <tr><td>Arvika</td></tr>
          </tbody>
        </table>
      </data-table>
    </section>`, { modules: [TABLE] });

    await page.waitForSelector('data-table[data-upgraded]');
    await page.locator('data-table th[data-sort] button').click();
    const order = await page.locator('data-table tbody td').allTextContents();
    // In Swedish collation, Ö sorts AFTER Z (Arvika, Zürich, Örebro)
    expect(order).toEqual(['Arvika', 'Zürich', 'Örebro']);
  });

  test('calendar-wc multi-day span title uses Intl.DateTimeFormat#formatRange', async ({ page }) => {
    await load(page, `<calendar-wc lang="en-US" data-size="large" data-month="4" data-year="2026"
      data-events='{"2026-04-06":{"label":"Sprint","end":"2026-04-08"}}'></calendar-wc>`,
    { modules: [CALENDAR] });

    await page.waitForSelector('calendar-wc[data-upgraded]');
    const title = await page.locator('calendar-wc .event-span').first().getAttribute('title');
    expect(title).toMatch(/^Sprint — Apr 6\s*[–-]\s*8$/);
    expect(title).not.toContain(' to ');
  });

  test('topic-map selects full CLDR plural categories (few/many) for Polish', async ({ page }) => {
    await load(page, `<topic-map lang="pl"
      data-label-page="{count} strona"
      data-label-pages-few="{count} strony"
      data-label-pages-many="{count} stron"
      data-label-pages="{count} stron"></topic-map>`,
    { modules: [TOPIC_MAP] });

    await page.waitForSelector('topic-map[data-upgraded]', { state: 'attached' });
    await page.locator('topic-map').evaluate((el) => {
      el.data = {
        vocabulary: {
          'skos:hasTopConcept': ['a', 'b'],
          concepts: [
            { '@id': 'a', 'skos:prefLabel': 'A' },
            { '@id': 'b', 'skos:prefLabel': 'B' },
          ],
        },
        pages: [
          { url: '/1/', title: '1', concepts: ['a'] },
          { url: '/2/', title: '2', concepts: ['a'] },
          { url: '/3/', title: '3', concepts: ['a'] },
          { url: '/4/', title: '4', concepts: ['b'] },
          { url: '/5/', title: '5', concepts: ['b'] },
          { url: '/6/', title: '6', concepts: ['b'] },
          { url: '/7/', title: '7', concepts: ['b'] },
          { url: '/8/', title: '8', concepts: ['b'] },
        ],
      };
    });

    await expect(page.locator('details[data-topic-node="a"] > summary > .topic-count')).toHaveText('3 strony');
    await expect(page.locator('details[data-topic-node="b"] > summary > .topic-count')).toHaveText('5 stron');
  });
});
