/**
 * Unit tests for `vb-tune` metadata generation (`scripts/build-tune-meta.js`)
 * and runtime helpers / live panel (`src/labs/vb-tune.js`).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { buildTuneMeta } from '../../scripts/build-tune-meta.js';
import {
  parseSpec,
  parseAttrSpec,
  discoverPropertyRules,
  resolveTokenControl,
  resolveAttrControl,
  resolveSelectInitialValue,
  resolveControlNumber,
  buildPatch,
  initVbTune,
} from '../../src/labs/vb-tune.js';

const ROOT = resolve(import.meta.dirname, '../..');
const META_PATH = resolve(ROOT, 'src/labs/vb-tune-meta.json');
const meta = JSON.parse(readFileSync(META_PATH, 'utf8'));

describe('build-tune-meta / vb-tune-meta.json', () => {
  test('emits globalAttrs from elements["*"] plus core VB global data attributes', () => {
    assert.ok(meta.globalAttrs['data-layout']?.enum?.includes('stack'));
    assert.ok(meta.globalAttrs['data-layout-gap']?.enum?.includes('m'));
    assert.equal(meta.globalAttrs['data-layout-gap']?.omit, true);
    assert.equal(meta.globalAttrs['data-layout-reverse']?.boolean, true);

    assert.deepEqual(meta.globalAttrs['data-mode'], { enum: ['light', 'dark'] });
    assert.deepEqual(meta.globalAttrs['data-fluid'], {
      enum: ['default', 'compact', 'spacious'],
      omit: true,
    });
    assert.ok(meta.globalAttrs['data-surface']?.enum?.includes('frosted'));
    assert.ok(meta.globalAttrs['data-surface']?.enum?.includes('paper'));
    assert.ok(meta.globalAttrs['data-theme']?.enum?.includes('modern'));
    assert.ok(meta.globalAttrs['data-theme']?.enum?.includes('swiss'));
    assert.ok(meta.globalAttrs['data-theme']?.enum?.includes('a11y-high-contrast'));
  });

  test('emits elementAttrs only for elements with enum or boolean attributes', () => {
    assert.equal('*' in meta.elementAttrs, false);
    assert.deepEqual(meta.elementAttrs['layout-card']?.['data-variant'], {
      enum: ['elevated', 'outlined', 'ghost'],
    });
    assert.ok(meta.elementAttrs['tab-set']?.['data-orientation']?.enum?.includes('vertical'));

    const synthetic = buildTuneMeta({
      '*': {
        attributes: {
          'data-layout-gap': { enum: ['s', 'm', 'l'], omit: true },
          'data-layout-fill': { boolean: true },
          'data-freeform': {},
        },
      },
      'demo-box': {
        attributes: {
          'data-variant': { enum: ['a', 'b'] },
          'data-open': { boolean: true },
          'data-ignored': { required: true },
        },
      },
      'empty-box': {
        attributes: {
          title: {},
        },
      },
    });

    assert.equal('data-freeform' in synthetic.globalAttrs, false);
    assert.deepEqual(synthetic.elementAttrs['demo-box'], {
      'data-variant': { enum: ['a', 'b'] },
      'data-open': { boolean: true },
    });
    assert.equal('empty-box' in synthetic.elementAttrs, false);
  });

  test('includes curated token groups with expected ranges, units, and easing options', () => {
    assert.deepEqual(meta.tokens['--hue-primary'], {
      control: 'range',
      min: 0,
      max: 360,
      step: 1,
      unit: '',
    });
    assert.deepEqual(meta.tokens['--lightness-primary'], {
      control: 'range',
      min: 10,
      max: 90,
      step: 1,
      unit: '%',
    });
    assert.deepEqual(meta.tokens['--chroma-primary'], {
      control: 'range',
      min: 0,
      max: 0.37,
      step: 0.005,
      unit: '',
    });
    assert.deepEqual(meta.tokens['--radius-m'], {
      control: 'range',
      min: 0,
      max: 32,
      step: 1,
      unit: 'px',
    });
    assert.deepEqual(meta.tokens['--size-unit'], {
      control: 'range',
      min: 0.15,
      max: 0.5,
      step: 0.0125,
      unit: 'rem',
    });
    assert.deepEqual(meta.tokens['--shape-depth'], {
      control: 'range',
      min: 0,
      max: 120,
      step: 2,
      unit: 'px',
    });
    assert.deepEqual(meta.tokens['--vb-border-angle'], {
      control: 'range',
      min: 0,
      max: 360,
      step: 1,
      unit: 'deg',
    });
    assert.deepEqual(meta.tokens['--duration-normal'], {
      control: 'range',
      min: 0,
      max: 1000,
      step: 25,
      unit: 'ms',
    });
    assert.deepEqual(meta.tokens['--color-primary'], { control: 'color' });

    const easeSpec = meta.tokens['--ease-default'];
    assert.equal(easeSpec.control, 'select');
    assert.deepEqual(
      easeSpec.options.map((/** @type {{ value: string }} */ o) => o.value),
      [
        'var(--ease-3)',
        'var(--ease-in-2)',
        'var(--ease-out-3)',
        'var(--ease-elastic-1)',
        'var(--ease-elastic-2)',
      ],
    );
    assert.ok(
      easeSpec.options.every(
        (/** @type {{ label: string }} */ o) => typeof o.label === 'string' && o.label.length > 0,
      ),
    );
  });
});

describe('parseSpec and parseAttrSpec', () => {
  test('parseSpec handles :root defaults, scoped selectors, deduplication, and invalid input', () => {
    assert.deepEqual(
      parseSpec('--hue-primary --radius-m section.hero:--radius-l :root:--hue-primary bad-token'),
      [
        { selector: ':root', name: '--hue-primary' },
        { selector: ':root', name: '--radius-m' },
        { selector: 'section.hero', name: '--radius-l' },
      ],
    );
    assert.deepEqual(parseSpec('[data-theme="dark"]:--hue-accent'), [
      { selector: '[data-theme="dark"]', name: '--hue-accent' },
    ]);
    assert.deepEqual(parseSpec(''), []);
    assert.deepEqual(parseSpec(null), []);
    assert.deepEqual(parseSpec('section{color:red}:--hue-primary'), []);
  });

  test('parseAttrSpec handles selector:attr pairs, lowercasing, deduplication, and invalid input', () => {
    assert.deepEqual(
      parseAttrSpec('main:data-layout-gap section.hero:data-layout-max :root:data-mode main:DATA-LAYOUT-GAP invalid'),
      [
        { selector: 'main', name: 'data-layout-gap' },
        { selector: 'section.hero', name: 'data-layout-max' },
        { selector: ':root', name: 'data-mode' },
      ],
    );
    assert.deepEqual(parseAttrSpec('main:123bad :data-mode'), []);
  });
});

describe('discoverPropertyRules', () => {
  test('extracts CSSPropertyRule entries and survives cross-origin SecurityError sheets', () => {
    class CSSPropertyRule {
      /**
       * @param {string} name
       * @param {string} syntax
       * @param {boolean} inherits
       * @param {string} initialValue
       */
      constructor(name, syntax, inherits, initialValue) {
        this.name = name;
        this.syntax = syntax;
        this.inherits = inherits;
        this.initialValue = initialValue;
      }
    }

    const crossOriginSheet = {
      get cssRules() {
        const err = new Error('Cannot access rules');
        err.name = 'SecurityError';
        throw err;
      },
    };

    const localSheet = {
      cssRules: [
        new CSSPropertyRule('--hue-primary', '<number>', true, '260'),
        new CSSPropertyRule('--radius-m', '<length>', true, '8px'),
        new CSSPropertyRule('--spotlight-x', '<percentage>', false, '50%'),
        new CSSPropertyRule('--vb-border-angle', '<angle>', false, '0deg'),
        new CSSPropertyRule('--brand-ink', '<color>', true, '#336699'),
        new CSSPropertyRule('--custom-delay', '<time>', true, '150ms'),
        {
          // Nested grouping rule
          cssRules: [new CSSPropertyRule('--nested-gap', '<length>', true, '1rem')],
        },
      ],
    };

    const rules = discoverPropertyRules([crossOriginSheet, localSheet]);
    assert.deepEqual(rules['--hue-primary'], {
      name: '--hue-primary',
      syntax: '<number>',
      inherits: true,
      initialValue: '260',
    });
    assert.deepEqual(rules['--radius-m'], {
      name: '--radius-m',
      syntax: '<length>',
      inherits: true,
      initialValue: '8px',
    });
    assert.equal(rules['--brand-ink']?.syntax, '<color>');
    assert.equal(rules['--custom-delay']?.initialValue, '150ms');
    assert.equal(rules['--nested-gap']?.initialValue, '1rem');
  });
});

describe('resolveTokenControl and resolveAttrControl', () => {
  test('maps @property syntaxes and merges curated meta ranges', () => {
    const propertyRules = {
      '--radius-m': { name: '--radius-m', syntax: '<length>', inherits: true, initialValue: '8px' },
      '--custom-angle': { name: '--custom-angle', syntax: '<angle>', inherits: false, initialValue: '45deg' },
      '--custom-pct': { name: '--custom-pct', syntax: '<percentage>', inherits: false, initialValue: '50%' },
      '--custom-color': { name: '--custom-color', syntax: '<color>', inherits: true, initialValue: '#ff0000' },
      '--custom-time': { name: '--custom-time', syntax: '<time>', inherits: true, initialValue: '200ms' },
      '--custom-num': { name: '--custom-num', syntax: '<number>', inherits: true, initialValue: '0.5' },
      '--layout-min': { name: '--layout-min', syntax: '*', inherits: false, initialValue: '' },
    };

    // Curated range overrides @property defaults while keeping syntax & initialValue.
    const radiusSpec = resolveTokenControl('--radius-m', meta, propertyRules);
    assert.equal(radiusSpec.control, 'range');
    assert.equal(radiusSpec.min, 0);
    assert.equal(radiusSpec.max, 32);
    assert.equal(radiusSpec.unit, 'px');
    assert.equal(radiusSpec.syntax, '<length>');
    assert.equal(radiusSpec.initialValue, '8px');

    assert.equal(resolveTokenControl('--custom-angle', meta, propertyRules).unit, 'deg');
    assert.equal(resolveTokenControl('--custom-angle', meta, propertyRules).max, 360);
    assert.equal(resolveTokenControl('--custom-pct', meta, propertyRules).unit, '%');
    assert.equal(resolveTokenControl('--custom-color', meta, propertyRules).control, 'color');
    assert.equal(resolveTokenControl('--custom-time', meta, propertyRules).unit, 'ms');
    assert.equal(resolveTokenControl('--custom-num', meta, propertyRules).step, 0.01);
    assert.equal(resolveTokenControl('--layout-min', meta, propertyRules).control, 'text');
    assert.equal(resolveTokenControl('--unknown-token', meta, propertyRules).control, 'text');
  });

  test('resolves elementAttrs before globalAttrs and falls back cleanly', () => {
    const cardVariant = resolveAttrControl('layout-card', 'data-variant', meta);
    assert.equal(cardVariant.control, 'select');
    assert.deepEqual(cardVariant.options, ['elevated', 'outlined', 'ghost']);

    const mainGap = resolveAttrControl('main', 'data-layout-gap', meta);
    assert.equal(mainGap.control, 'select');
    assert.ok(mainGap.options?.includes('l'));
    assert.equal(mainGap.omit, true);

    const boolAttr = resolveAttrControl('main', 'data-layout-reverse', meta);
    assert.equal(boolAttr.control, 'checkbox');
    assert.equal(boolAttr.boolean, true);

    const unknownAttr = resolveAttrControl('main', 'data-my-custom', meta);
    assert.equal(unknownAttr.control, 'text');
  });

  test('resolves minified leading-dot decimals, clamp() fallbacks, and var(--ease-*) select options', () => {
    // Minified CSS numbers (e.g. esbuild `.25rem`, `.2s`, `.02`)
    assert.equal(resolveControlNumber('.25rem', 'rem', 16), 0.25);
    assert.equal(resolveControlNumber('.2s', 'ms', 16), 200);
    assert.equal(resolveControlNumber('.02', '', 16), 0.02);

    // Non-layout clamp() fallback resolves midpoint (and snaps to step when provided)
    assert.equal(
      resolveControlNumber('clamp(.225rem, .0714vi + .2107rem, .275rem)', 'rem', 16),
      0.25,
    );
    assert.equal(
      resolveControlNumber('clamp(55ch, 45ch + 10vi, 70ch)', 'ch', 16),
      62.5,
    );
    assert.equal(
      resolveControlNumber('clamp(55ch, 45ch + 10vi, 70ch)', 'ch', 16, { step: 1 }),
      63,
    );

    // var(--ease-*) select resolution matches minified cubic-bezier computed values
    const easeOptions = meta.tokens['--ease-default'].options;
    const cssVars = /** @type {Record<string, string>} */ ({
      '--ease-3': 'cubic-bezier(0.4, 0, 0.2, 1)',
      '--ease-in-2': 'cubic-bezier(0.4, 0, 1, 1)',
      '--ease-out-3': 'cubic-bezier(0, 0, 0.3, 1)',
      '--ease-elastic-1': 'cubic-bezier(0.5, 0.75, 0.75, 1.25)',
      '--ease-elastic-2': 'cubic-bezier(0.5, 1, 0.75, 1.25)',
    });
    assert.equal(
      resolveSelectInitialValue('cubic-bezier(.4, 0, .2, 1)', easeOptions, (k) => cssVars[k] ?? ''),
      'var(--ease-3)',
    );
    assert.equal(
      resolveSelectInitialValue('cubic-bezier(.5, .75, .75, 1.25)', easeOptions, (k) => cssVars[k] ?? ''),
      'var(--ease-elastic-1)',
    );
    assert.equal(
      resolveSelectInitialValue('cubic-bezier(0.1, 0.2, 0.3, 0.4)', easeOptions, (k) => cssVars[k] ?? ''),
      'cubic-bezier(0.1, 0.2, 0.3, 0.4)',
    );
  });
});

describe('buildPatch', () => {
  test('emits only changed valid entries, scopes non-:root tokens, and blocks invalid/injected payloads', () => {
    const radiusSpec = resolveTokenControl('--radius-m', meta);
    const hueSpec = resolveTokenControl('--hue-primary', meta);
    const easeSpec = resolveTokenControl('--ease-default', meta);
    const colorSpec = resolveTokenControl('--color-primary', meta);
    const gapSpec = resolveAttrControl('main', 'data-layout-gap', meta);
    const reverseSpec = resolveAttrControl('main', 'data-layout-reverse', meta);

    const patch = buildPatch({
      tokens: [
        // Valid :root change (selector omitted)
        { selector: ':root', name: '--radius-m', from: '8px', to: '12px', spec: radiusSpec },
        // Unchanged entry (omitted)
        { selector: ':root', name: '--hue-primary', from: '260', to: '260', spec: hueSpec },
        // Valid scoped token (selector included)
        { selector: 'section.hero', name: '--hue-primary', from: '260', to: '180', spec: hueSpec },
        // Valid select easing token
        { selector: ':root', name: '--ease-default', from: 'var(--ease-3)', to: 'var(--ease-elastic-1)', spec: easeSpec },
        // Valid color token
        { selector: ':root', name: '--color-primary', from: '#3b82f6', to: '#10b981', spec: colorSpec },
        // Invalid out-of-range value (rejected)
        { selector: ':root', name: '--radius-m', from: '8px', to: '999px', spec: radiusSpec },
        // Invalid unit (rejected)
        { selector: ':root', name: '--radius-m', from: '8px', to: '12rem', spec: radiusSpec },
        // Injection attempt in select token (rejected)
        { selector: ':root', name: '--ease-default', from: 'var(--ease-3)', to: 'red; background: url(evil)', spec: easeSpec },
        // Injection attempt in color token (rejected)
        { selector: ':root', name: '--color-primary', from: '#3b82f6', to: 'url(javascript:alert(1))', spec: colorSpec },
        // Invalid token name (rejected)
        { selector: ':root', name: 'not-a-token', from: 'a', to: 'b' },
      ],
      attrs: [
        // Valid enum change
        { selector: 'main', name: 'data-layout-gap', from: 'm', to: 'l', spec: gapSpec },
        // Unchanged attr (omitted)
        { selector: 'main', name: 'data-layout-gap', from: 'm', to: 'm', spec: gapSpec },
        // Valid optional attr unset
        { selector: 'section.hero', name: 'data-layout-gap', from: 'l', to: null, spec: gapSpec },
        // Valid boolean toggle
        { selector: 'main', name: 'data-layout-reverse', from: false, to: true, spec: reverseSpec },
        // Non-enum injection attempt (rejected)
        { selector: 'main', name: 'data-layout-gap', from: 'm', to: '"><script>alert(1)</script>', spec: gapSpec },
        // Unsafe selector (rejected)
        { selector: 'main{color:red}', name: 'data-layout-gap', from: 'm', to: 'l', spec: gapSpec },
      ],
    });

    assert.deepEqual(patch, {
      tokens: [
        { name: '--radius-m', from: '8px', to: '12px' },
        { selector: 'section.hero', name: '--hue-primary', from: '260', to: '180' },
        { name: '--ease-default', from: 'var(--ease-3)', to: 'var(--ease-elastic-1)' },
        { name: '--color-primary', from: '#3b82f6', to: '#10b981' },
      ],
      attrs: [
        { selector: 'main', name: 'data-layout-gap', from: 'm', to: 'l' },
        { selector: 'section.hero', name: 'data-layout-gap', from: 'l', to: null },
        { selector: 'main', name: 'data-layout-reverse', from: false, to: true },
      ],
    });
  });
});

describe('initVbTune live DOM and reset behavior', () => {
  test('live-updates tokens and attributes, emits patch, and resets cleanly to initial state', async () => {
    const dom = parseHTML(`<!doctype html>
      <html style="--hue-primary: 260;">
        <body>
          <main data-layout="stack" data-layout-gap="m">
            <section class="hero"><p>Hello</p></section>
          </main>
        </body>
      </html>`);

    // Provide minimal Shadow DOM + CustomEvent + customElements shims for linkedom.
    const prevGlobals = {
      HTMLElement: globalThis.HTMLElement,
      customElements: globalThis.customElements,
      CustomEvent: globalThis.CustomEvent,
      document: globalThis.document,
    };

    /** @type {Map<string, any>} */
    const registry = new Map();
    /** @type {any} */
    const FakeBase = dom.HTMLElement;
    if (typeof FakeBase.prototype.attachShadow !== 'function') {
      FakeBase.prototype.attachShadow = function attachShadow() {
        const shadow = dom.document.createElement('div');
        /** @type {any} */ (this).shadowRoot = shadow;
        return shadow;
      };
    }

    /** @type {any} */ (globalThis).HTMLElement = FakeBase;
    /** @type {any} */ (globalThis).document = dom.document;
    /** @type {any} */ (globalThis).CustomEvent = dom.CustomEvent;
    /** @type {any} */ (globalThis).customElements = {
      get: (/** @type {string} */ tag) => registry.get(tag),
      define: (/** @type {string} */ tag, /** @type {any} */ Ctor) => registry.set(tag, Ctor),
    };

    const origCreateElement = dom.document.createElement.bind(dom.document);
    dom.document.createElement = (/** @type {string} */ tag) => {
      if (tag.toLowerCase() === 'vb-tune-panel') {
        const Ctor = registry.get('vb-tune-panel');
        if (Ctor) {
          const el = origCreateElement('vb-tune-panel');
          Object.setPrototypeOf(el, Ctor.prototype);
          el.attachShadow({ mode: 'open' });
          el._tokenStates = [];
          el._attrStates = [];
          el._collapsed = false;
          el._doc = null;
          el._win = null;
          el._badgeEl = null;
          el._jsonEl = null;
          return el;
        }
      }
      return origCreateElement(tag);
    };

    const fakeWin = /** @type {any} */ ({
      getComputedStyle: (/** @type {any} */ el) => ({
        fontSize: '16px',
        getPropertyValue: (/** @type {string} */ prop) => {
          const inline = el?.style?.getPropertyValue?.(prop);
          if (inline) return inline;
          if (prop === '--radius-m') return '8px';
          return '';
        },
      }),
      navigator: {
        clipboard: {
          written: '',
          async writeText(/** @type {string} */ text) {
            this.written = text;
          },
        },
      },
      setTimeout: () => 0,
    });

    try {
      const api = await initVbTune({
        doc: dom.document,
        win: fakeWin,
        meta,
        propertyRules: {
          '--hue-primary': { name: '--hue-primary', syntax: '<number>', inherits: true, initialValue: '260' },
          '--radius-m': { name: '--radius-m', syntax: '<length>', inherits: true, initialValue: '8px' },
        },
        tokens: '--hue-primary --radius-m',
        attrs: 'main:data-layout-gap section.hero:data-layout-max main:data-layout-reverse',
      });

      assert.ok(api.panel, 'Expected <vb-tune-panel> to mount');
      assert.deepEqual(api.getPatch(), { tokens: [], attrs: [] });

      const shadow = /** @type {any} */ (api.panel).shadowRoot;
      const hueRange = shadow.querySelector('input[type="range"][aria-label="--hue-primary"]');
      const radiusRange = shadow.querySelector('input[type="range"][aria-label="--radius-m"]');
      const gapSelect = shadow.querySelector('select[aria-label="main data-layout-gap"]');
      const maxSelect = shadow.querySelector('select[aria-label="section.hero data-layout-max"]');
      const reverseBox = shadow.querySelector('input[type="checkbox"][aria-label="main data-layout-reverse"]');

      /**
       * Helper to choose an option on a linkedom `<select>`.
       *
       * @param {any} selectEl
       * @param {string} nextVal
       */
      const chooseOption = (selectEl, nextVal) => {
        /** @type {any} */
        let match = null;
        for (const opt of selectEl.querySelectorAll('option')) {
          if (opt.value === nextVal) match = opt;
          else opt.removeAttribute('selected');
        }
        if (match) {
          match.setAttribute('selected', '');
          match.selected = true;
        }
        selectEl.dispatchEvent(new dom.Event('change'));
      };

      // Live-update tokens and attributes
      hueRange.value = '180';
      hueRange.dispatchEvent(new dom.Event('input'));
      radiusRange.value = '12';
      radiusRange.dispatchEvent(new dom.Event('input'));
      chooseOption(gapSelect, 'l');
      chooseOption(maxSelect, 'wide');
      reverseBox.checked = true;
      reverseBox.dispatchEvent(new dom.Event('change'));

      const mainEl = dom.document.querySelector('main');
      const heroEl = dom.document.querySelector('section.hero');
      assert.equal(dom.document.documentElement.style.getPropertyValue('--hue-primary'), '180');
      assert.equal(dom.document.documentElement.style.getPropertyValue('--radius-m'), '12px');
      assert.equal(mainEl?.getAttribute('data-layout-gap'), 'l');
      assert.equal(heroEl?.getAttribute('data-layout-max'), 'wide');
      assert.equal(mainEl?.hasAttribute('data-layout-reverse'), true);

      const expectedPatch = {
        tokens: [
          { name: '--hue-primary', from: '260', to: '180' },
          { name: '--radius-m', from: '8px', to: '12px' },
        ],
        attrs: [
          { selector: 'main', name: 'data-layout-gap', from: 'm', to: 'l' },
          { selector: 'section.hero', name: 'data-layout-max', from: null, to: 'wide' },
          { selector: 'main', name: 'data-layout-reverse', from: false, to: true },
        ],
      };

      assert.deepEqual(api.getPatch(), expectedPatch);
      assert.deepEqual(fakeWin.__vbTunePatch, expectedPatch);

      // Copy patch dispatches `vb-tune:apply` and writes clipboard JSON
      /** @type {any} */
      let appliedEvent = null;
      api.panel.addEventListener('vb-tune:apply', (/** @type {any} */ e) => {
        appliedEvent = e.detail;
      });
      const copyBtn = shadow.querySelector('button.primary');
      copyBtn.dispatchEvent(new dom.Event('click'));
      await new Promise((r) => setTimeout(r, 10));
      assert.deepEqual(appliedEvent, { patch: expectedPatch });
      assert.deepEqual(JSON.parse(fakeWin.navigator.clipboard.written), expectedPatch);

      // Reset restores originally-inline token, removes non-inline token, and restores all attributes
      api.reset();
      assert.equal(dom.document.documentElement.style.getPropertyValue('--hue-primary'), '260');
      assert.equal(dom.document.documentElement.style.getPropertyValue('--radius-m'), '');
      assert.equal(mainEl?.getAttribute('data-layout-gap'), 'm');
      assert.equal(heroEl?.getAttribute('data-layout-max'), null);
      assert.equal(mainEl?.hasAttribute('data-layout-reverse'), false);
      assert.deepEqual(api.getPatch(), { tokens: [], attrs: [] });

      api.destroy();
      assert.equal(dom.document.querySelector('vb-tune-panel'), null);
    } finally {
      globalThis.HTMLElement = prevGlobals.HTMLElement;
      globalThis.customElements = prevGlobals.customElements;
      globalThis.CustomEvent = prevGlobals.CustomEvent;
      globalThis.document = prevGlobals.document;
    }
  });
});
