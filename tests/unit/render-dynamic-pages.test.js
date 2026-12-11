import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  RenderDynamicPages,
  renderPerformanceSection,
  renderResilienceSections,
} from '../../site/plugins/render-dynamic-pages.js';

const ROOT = resolve(import.meta.dirname, '../..');

describe('RenderDynamicPages plugin', () => {
  it('renders actual docs/architecture/resilience-matrix.html using site/data/resilience.json with zero template leftovers', async () => {
    const src = readFileSync(resolve(ROOT, 'site/src/pages/docs/architecture/resilience-matrix.html'), 'utf8');
    const resilience = JSON.parse(readFileSync(resolve(ROOT, 'site/data/resilience.json'), 'utf8'));

    assert.ok(!src.includes('{%'), 'source page should not carry dead Nunjucks directives');
    assert.ok(!src.includes('{{'), 'source page should not carry dead mustache directives');

    const file = { path: 'site/src/pages/docs/architecture/resilience-matrix.html', src };
    const plugin = new RenderDynamicPages({ file, data: { resilience } });
    await plugin.init();

    assert.ok(file.src.includes('<code>&lt;accordion-wc&gt;</code>'));
    assert.ok(file.src.includes('id="note-accordion-wc"'));
    assert.ok(file.src.includes('<code>&lt;youtube-player&gt;</code>'));
    assert.ok(file.src.includes('id="note-youtube-player"'));
    assert.ok(file.src.includes('<dt>No-JS</dt>'));
    assert.ok(!file.src.includes('{%'));
    assert.ok(!file.src.includes('{{'));
    assert.ok(!file.src.includes('${'));
  });

  it('covers all core web components in site/data/resilience.json with valid schema', () => {
    const resilience = JSON.parse(readFileSync(resolve(ROOT, 'site/data/resilience.json'), 'utf8'));
    const wcDir = resolve(ROOT, 'src/web-components');
    const expectedDirs = readdirSync(wcDir)
      .filter((name) => !name.startsWith('_') && statSync(resolve(wcDir, name)).isDirectory())
      .sort();

    assert.ok(Array.isArray(resilience.dimensions) && resilience.dimensions.length === 6);
    assert.ok(Array.isArray(resilience.components));

    const validStatuses = new Set(['full', 'partial', 'none', 'untested']);
    const dimensionKeys = resilience.dimensions.map((d) => d.key);
    const seen = new Set();

    for (const comp of resilience.components) {
      assert.equal(typeof comp.name, 'string');
      assert.ok(comp.name.length > 0);
      assert.ok(!seen.has(comp.name), `Duplicate resilience entry for "${comp.name}"`);
      seen.add(comp.name);

      for (const key of dimensionKeys) {
        assert.ok(
          validStatuses.has(comp[key]),
          `Invalid status "${comp[key]}" for ${comp.name}.${key}`,
        );
      }
      assert.equal(typeof comp.notes, 'string', `Expected string notes for ${comp.name}`);
      assert.ok(comp.notes.trim().length > 0, `Expected non-empty notes for ${comp.name}`);
    }

    const actualNames = [...seen].sort();
    const missing = expectedDirs.filter((name) => !seen.has(name));
    const extra = actualNames.filter((name) => !expectedDirs.includes(name));

    assert.deepEqual(missing, [], `Missing resilience.json entries: ${missing.join(', ')}`);
    assert.deepEqual(extra, [], `Extra resilience.json entries not in src/web-components/: ${extra.join(', ')}`);
    assert.equal(resilience.components.length, expectedDirs.length);
  });

  it('renders actual docs/performance/index.html with populated budgetReport and zero template leftovers', async () => {
    const src = readFileSync(resolve(ROOT, 'site/src/pages/docs/performance/index.html'), 'utf8');

    const budgetReport = {
      artifacts: {
        'vanilla-breeze-core.css': { raw: 409600, gzip: 71680, brotli: 56320, budget: 81920, status: 'ok' },
        'vanilla-breeze.js': { raw: 204800, gzip: 61440, brotli: 49152, budget: 51200, status: 'exceeded' },
        'themes/nord.css': { raw: 2048, gzip: 1024, brotli: 800 },
        'components/tab-set.js': { raw: 4096, gzip: 1536, brotli: 1200 },
      },
      totals: { raw: 614400, gzip: 133120, brotli: 105472 },
    };

    const file = { path: 'site/src/pages/docs/performance/index.html', src };
    const plugin = new RenderDynamicPages({ file, data: { budgetReport } });
    await plugin.init();

    assert.ok(file.src.includes('<code>vanilla-breeze-core.css</code>'));
    assert.ok(file.src.includes('<strong>OVER</strong>'));
    assert.ok(file.src.includes('<code>themes/nord.css</code>'));
    assert.ok(file.src.includes('<code>components/tab-set.js</code>'));
    assert.ok(file.src.includes('<tfoot>'));
    assert.ok(!file.src.includes('{{'));
    assert.ok(!file.src.includes('${'));
  });

  it('handles missing or empty data gracefully', () => {
    const perfHtml = renderPerformanceSection(undefined);
    assert.ok(perfHtml.includes('Budget report not available'));
    assert.ok(perfHtml.includes('No data available'));

    const resSections = renderResilienceSections(null);
    assert.ok(resSections.matrix.includes('<h2>Component Matrix</h2>'));
    assert.ok(resSections.dimensions.includes('<h2>Dimensions</h2>'));
    assert.ok(resSections.notes.includes('<h2>Component Notes</h2>'));
  });

  it('preserves $&, $$, and $1 sequences without String.prototype.replace corruption', async () => {
    const file = {
      path: 'site\\src\\pages\\docs\\architecture\\resilience-matrix.html',
      src: '<section><h2>Component Matrix</h2></section><section><h2>Dimensions</h2></section><section><h2>Component Notes</h2></section>',
    };
    const resilience = {
      dimensions: [{ key: 'noJs', label: 'No-JS', description: 'Costs $100 and keeps $& intact' }],
      components: [
        {
          name: 'test-wc',
          noJs: 'untested',
          notes: 'Supports $$ and $& tokens literally',
        },
        {
          name: 'blank-note-wc',
          noJs: 'full',
          notes: '   ',
        },
      ],
    };

    const plugin = new RenderDynamicPages({ file, data: { resilience } });
    await plugin.init();

    assert.ok(file.src.includes('Costs $100 and keeps $&amp; intact'));
    assert.ok(file.src.includes('Supports $$ and $&amp; tokens literally'));
    assert.ok(file.src.includes('<td data-status="untested">Untested</td>'));
    assert.ok(file.src.includes('<code>&lt;blank-note-wc&gt;</code></td><td data-status="full">Full</td><td>&mdash;</td>'));
    assert.ok(!file.src.includes('id="note-blank-note-wc"'));

    const perfFile = {
      path: 'site\\src\\pages\\docs\\performance\\index.html',
      src: '<section><h2>Bundle Inventory</h2></section>',
    };
    await new RenderDynamicPages({
      file: perfFile,
      data: {
        budgetReport: {
          artifacts: { 'bundle-$&-$$-$1.js': { raw: 1024, gzip: 512, brotli: 256, status: 'ok' } },
        },
      },
    }).init();
    assert.ok(perfFile.src.includes('<code>bundle-$&amp;-$$-$1.js</code>'));
  });

  it('enforces VALID_STATUSES allowlist and escapes HTML special characters in data values', () => {
    const perf = renderPerformanceSection({
      artifacts: {
        'x<script>alert(1)</script>.js': { raw: 1024, gzip: 512, brotli: 256 },
      },
    });
    assert.ok(!perf.includes('<script>'));
    assert.ok(perf.includes('&lt;script&gt;'));

    const res = renderResilienceSections({
      dimensions: [{ key: 'k', label: '<b>L</b>', description: 'D "q"' }],
      components: [{ name: 'a"b', k: 'invalid"><x>', notes: '<img src=x onerror=1>' }],
    });
    assert.ok(!res.matrix.includes('<b>L</b>'));
    assert.ok(!res.matrix.includes('<img '));
    assert.ok(res.matrix.includes('data-status="none"'));
    assert.ok(!res.matrix.includes('invalid'));
  });

  it('preserves v0.7.4 a11y and changelog renderers', async () => {
    const a11yFile = {
      path: 'site/src/pages/docs/accessibility/index.html',
      src: '<div><!-- generated:a11y-keyboard --></div><div><!-- generated:a11y-aria --></div><div><!-- generated:a11y-announcements --></div>',
    };
    await new RenderDynamicPages({ file: a11yFile, data: {} }).init();
    assert.ok(!a11yFile.src.includes('<!-- generated:a11y-keyboard -->'));
    assert.ok(!a11yFile.src.includes('<!-- generated:a11y-aria -->'));
    assert.ok(!a11yFile.src.includes('<!-- generated:a11y-announcements -->'));
    assert.ok(a11yFile.src.includes('<data-table>'));

    const changelogFile = {
      path: 'site/src/pages/changelog/index.html',
      src: '<main><!-- changelog:releases --></main>',
    };
    await new RenderDynamicPages({ file: changelogFile, data: {} }).init();
    assert.ok(!changelogFile.src.includes('<!-- changelog:releases -->'));
    assert.ok(changelogFile.src.includes('class="changelog-entries"'));
  });

  it('leaves unrelated files untouched', async () => {
    const original = '<section><h2>Bundle Inventory</h2><p>Keep me</p></section>';
    const file = { path: 'site/src/pages/docs/other.html', src: original };
    await new RenderDynamicPages({ file, data: {} }).init();
    assert.equal(file.src, original);

    const nonHtml = { path: 'site/src/pages/docs/performance/index.json', src: original };
    await new RenderDynamicPages({ file: nonHtml, data: {} }).init();
    assert.equal(nonHtml.src, original);
  });
});
