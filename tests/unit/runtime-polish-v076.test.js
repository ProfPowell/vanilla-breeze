// @ts-nocheck -- unit test DOM/storage/fetch fakes intentionally diverge from full DOM types
/**
 * Unit tests for v0.7.6 runtime, Form Next, ThemeManager, VBStore, VBService,
 * lazy-guards, utils, sanitize-html, labs, and types.d.ts polish.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';

import { escapeHtml, escapeAttr, safeHref } from '../../src/lib/escape-html.js';
import { VBStore } from '../../src/lib/vb-store.js';
import { VBService } from '../../src/lib/vb-service.js';
import { CORE_GUARDS, extractGuardAttributes } from '../../src/lib/lazy-guards.js';
import { FULL_GUARDS } from '../../src/lib/lazy-guards-full.js';
import { sanitizeHTML, sanitizeSVG } from '../../src/lib/sanitize-html.js';
import { SoundManager } from '../../src/lib/sound-manager.js';
import { VBLabs, SoundManager as LabsSoundManager } from '../../src/labs/labs.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('escape-html shared helpers', () => {
  it('escapeHtml and escapeAttr escape all 5 HTML characters and handle nullish values', () => {
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(undefined), '');
    assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    assert.equal(escapeAttr(`"a' & <b >`), '&quot;a&#39; &amp; &lt;b &gt;');
    assert.equal(escapeHtml(42), '42');
  });

  it('safeHref allows safe http/https, relative, and mailto URLs', () => {
    assert.equal(safeHref('https://example.com/path?a=1#h'), 'https://example.com/path?a=1#h');
    assert.equal(safeHref('  http://example.com  '), 'http://example.com');
    assert.equal(safeHref('/docs/intro#top'), '/docs/intro#top');
    assert.equal(safeHref('./local/page.html'), './local/page.html');
    assert.equal(safeHref('#section'), '#section');
    assert.equal(safeHref('mailto:hello@example.com'), 'mailto:hello@example.com');
    assert.equal(safeHref('/docs/a:b'), '/docs/a:b');
  });

  it('safeHref respects allowRelative and allowMailto options', () => {
    assert.equal(safeHref('/relative', { allowRelative: false }), null);
    assert.equal(safeHref('#hash', { allowRelative: false }), null);
    assert.equal(safeHref('mailto:hi@example.com', { allowMailto: false }), null);
    assert.equal(safeHref('https://example.com', { allowRelative: false, allowMailto: false }), 'https://example.com');
  });

  it('safeHref blocks javascript:, vbscript:, data:, control-char obfuscation, and empty values', () => {
    assert.equal(safeHref('javascript:alert(1)'), null);
    assert.equal(safeHref('  JaVa\tScRiPt:alert(1)'), null);
    assert.equal(safeHref('\u0000\u0007javascript:alert(1)'), null);
    assert.equal(safeHref('java script:alert(1)'), null);
    assert.equal(safeHref('vbscript:msgbox(1)'), null);
    assert.equal(safeHref('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(safeHref(''), null);
    assert.equal(safeHref('   \t\n  '), null);
    assert.equal(safeHref(null), null);
    assert.equal(safeHref(undefined), null);
    assert.equal(safeHref(123), null);
  });
});

describe('VBStore storage SecurityError & SSR fallback', () => {
  const originalLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  afterEach(() => {
    VBStore.configure({ backend: null });
    if (originalLocalStorageDesc) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDesc);
    } else {
      delete globalThis.localStorage;
    }
  });

  it('falls back to in-memory Map when localStorage getter throws SecurityError', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        const err = new Error('The operation is insecure.');
        err.name = 'SecurityError';
        throw err;
      },
    });
    VBStore.configure({ backend: null });

    await VBStore.set('theme', 'current', { mode: 'dark' });
    assert.deepEqual(await VBStore.get('theme', 'current'), { mode: 'dark' });
    const items = await VBStore.list('theme');
    assert.equal(items.length, 1);
    assert.equal(items[0].key, 'current');
    await VBStore.remove('theme', 'current');
    assert.equal(await VBStore.get('theme', 'current'), null);
  });

  it('falls back to in-memory Map when localStorage is undefined (SSR/Node)', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: undefined,
    });
    VBStore.configure({ backend: null });

    await VBStore.set('ssr', 'k', 'ok');
    assert.equal(await VBStore.get('ssr', 'k'), 'ok');
    await VBStore.clear('ssr');
    assert.equal(await VBStore.get('ssr', 'k'), null);
  });

  it('falls back to in-memory Map when localStorage.setItem throws QuotaExceededError', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        length: 0,
        key: () => null,
        getItem: () => null,
        setItem() { throw new Error('QuotaExceededError'); },
        removeItem() { throw new Error('SecurityError'); },
      },
    });
    VBStore.configure({ backend: null });

    await VBStore.set('quota', 'k', { a: 1 });
    assert.deepEqual(await VBStore.get('quota', 'k'), { a: 1 });
    await VBStore.clearAll();
    assert.equal(await VBStore.get('quota', 'k'), null);
  });
});

describe('ThemeManager singleton, storage safety, pre-init unsaved, cross-tab reset, SSR', () => {
  const tmUrl = new URL('../../src/lib/theme-manager.js', import.meta.url).href;
  const savedWindow = globalThis.window;
  const savedDocument = globalThis.document;
  const savedGetComputedStyle = globalThis.getComputedStyle;
  const savedCustomEvent = globalThis.CustomEvent;
  const savedMutationObserver = globalThis.MutationObserver;

  function resetThemeManagerSingleton() {
    delete globalThis[Symbol.for('vb.themeManager')];
    delete globalThis[Symbol.for('vb.themeManager.state')];
    VBStore.configure({ backend: null });
  }

  function installDom(html = '<!doctype html><html><head></head><body></body></html>') {
    const dom = parseHTML(html);
    const listeners = new Map();
    const fakeWindow = {
      VB: {},
      matchMedia: () => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(evt) {
        for (const fn of listeners.get(evt.type) ?? []) fn(evt);
        return true;
      },
    };
    globalThis.window = fakeWindow;
    globalThis.document = dom.document;
    globalThis.getComputedStyle = () => ({
      backgroundColor: 'transparent',
      getPropertyValue: () => '',
    });
    globalThis.CustomEvent = class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    };
    globalThis.MutationObserver = class MutationObserver {
      observe() {}
      disconnect() {}
    };
    return { dom, fakeWindow, listeners };
  }

  beforeEach(() => {
    resetThemeManagerSingleton();
  });

  afterEach(() => {
    resetThemeManagerSingleton();
    if (savedWindow === undefined) delete globalThis.window;
    else globalThis.window = savedWindow;
    if (savedDocument === undefined) delete globalThis.document;
    else globalThis.document = savedDocument;
    if (savedGetComputedStyle === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = savedGetComputedStyle;
    if (savedCustomEvent === undefined) delete globalThis.CustomEvent;
    else globalThis.CustomEvent = savedCustomEvent;
    if (savedMutationObserver === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = savedMutationObserver;
  });

  it('shares one singleton instance and state across split module chunks', async () => {
    installDom();
    const a = await import(`${tmUrl}?chunk=a-${Date.now()}`);
    const b = await import(`${tmUrl}?chunk=b-${Date.now()}`);

    assert.equal(a.ThemeManager, b.ThemeManager);
    await a.ThemeManager.init();
    b.ThemeManager.setMode('dark', { persist: false });
    assert.equal(a.ThemeManager.load().mode, 'dark');
    assert.equal(globalThis.window.VB.themeManager, a.ThemeManager);
  });

  it('does not leak a pre-init persist:false pick on a subsequent save()', async () => {
    installDom();
    const stored = new Map();
    VBStore.configure({
      backend: {
        async getRaw(k) { return stored.get(k) ?? null; },
        async setRaw(k, v) { stored.set(k, v); },
        async removeRaw(k) { stored.delete(k); },
        async keys(p) { return [...stored.keys()].filter((k) => k.startsWith(p)); },
      },
    });
    const { ThemeManager } = await import(`${tmUrl}?preinit=${Date.now()}`);
    // Call persist:false BEFORE init()
    ThemeManager.setMode('dark', { persist: false });
    // Now persist an unrelated preference
    ThemeManager.setAccent('ocean');
    // Wait for fire-and-forget VBStore.set
    await Promise.resolve();
    const raw = stored.get('vb:theme:current');
    assert.ok(raw, 'expected saved theme entry');
    const savedData = JSON.parse(raw).data;
    assert.equal(savedData.accent, 'ocean');
    assert.equal(savedData.mode, 'auto', 'unsaved pre-init mode must not leak into store');
    assert.equal(ThemeManager.load().mode, 'dark', 'screen state keeps unsaved mode');
  });

  it('handles cross-tab reset() (e.newValue === null) and localStorage.clear() (e.key === null)', async () => {
    const { dom, fakeWindow } = installDom();
    const { ThemeManager } = await import(`${tmUrl}?xtab=${Date.now()}`);
    await ThemeManager.init();
    ThemeManager.setMode('dark');
    assert.equal(dom.document.documentElement.dataset.mode, 'dark');

    // Cross-tab reset(): key === 'vb:theme:current', newValue === null
    fakeWindow.dispatchEvent({ type: 'storage', key: 'vb:theme:current', newValue: null });
    await Promise.resolve();
    assert.equal(ThemeManager.load().mode, 'auto');
    assert.equal(dom.document.documentElement.dataset.mode, 'light');

    // Cross-tab localStorage.clear(): key === null, newValue === null
    ThemeManager.setMode('dark');
    assert.equal(ThemeManager.load().mode, 'dark');
    fakeWindow.dispatchEvent({ type: 'storage', key: null, newValue: null });
    await Promise.resolve();
    assert.equal(ThemeManager.load().mode, 'auto');
  });

  it('cross-tab reset() does not clobber a page-local pick on screen', async () => {
    const { fakeWindow } = installDom();
    const { ThemeManager } = await import(`${tmUrl}?xtab-local=${Date.now()}`);
    await ThemeManager.init();
    ThemeManager.setMode('dark', { persist: false });

    fakeWindow.dispatchEvent({ type: 'storage', key: 'vb:theme:current', newValue: null });
    await Promise.resolve();
    assert.equal(ThemeManager.load().mode, 'dark');
  });

  it('survives throwing VBStore backend in ThemeManager.init() and works in SSR without window.matchMedia', async () => {
    delete globalThis.window;
    delete globalThis.document;
    VBStore.configure({
      backend: {
        async getRaw() { throw new Error('SecurityError'); },
        async setRaw() { throw new Error('SecurityError'); },
        async removeRaw() { throw new Error('SecurityError'); },
        async keys() { throw new Error('SecurityError'); },
      },
    });
    const { ThemeManager } = await import(`${tmUrl}?ssr=${Date.now()}`);
    const state = await ThemeManager.init();
    assert.equal(state.mode, 'auto');
    assert.equal(ThemeManager.getEffectiveMode(), 'light');
    assert.equal(ThemeManager.getState().effectiveMode, 'light');
  });
});

describe('lazy-guards attributeFilter derivation', () => {
  it('extractGuardAttributes derives exact attributes and excludes noisy attributes', () => {
    const coreAttrs = extractGuardAttributes(CORE_GUARDS);
    const fullAttrs = extractGuardAttributes(FULL_GUARDS);

    assert.ok(coreAttrs.includes('data-wizard'));
    assert.ok(coreAttrs.includes('data-autosave'));
    assert.ok(coreAttrs.includes('data-scroll-hide'));
    assert.ok(coreAttrs.includes('target'));
    assert.ok(coreAttrs.includes('type'));
    assert.ok(fullAttrs.includes('commandfor'));
    assert.ok(fullAttrs.includes('data-emoji'));

    for (const noisy of ['style', 'class', 'aria-label', 'hidden', 'tabindex']) {
      assert.equal(fullAttrs.includes(noisy), false, `attributeFilter must not include ${noisy}`);
    }
  });

  it('lateObserver passes attributeFilter to MutationObserver.observe()', async () => {
    const savedDoc = globalThis.document;
    const savedMO = globalThis.MutationObserver;
    const observeCalls = [];
    try {
      globalThis.document = {
        documentElement: {},
        querySelector: () => null,
      };
      globalThis.MutationObserver = class {
        observe(_target, opts) { observeCalls.push(opts); }
        disconnect() {}
      };
      const mod = await import(`../../src/lib/lazy-guards.js?obs=${Date.now()}`);
      mod.runGuards([
        { selector: '[data-foo], input[type="range"][data-bar]', load: async () => {} },
      ]);
      assert.equal(observeCalls.length, 1);
      assert.equal(observeCalls[0].attributes, true);
      assert.deepEqual(observeCalls[0].attributeFilter, ['data-bar', 'data-foo', 'type']);
    } finally {
      if (savedDoc === undefined) delete globalThis.document;
      else globalThis.document = savedDoc;
      if (savedMO === undefined) delete globalThis.MutationObserver;
      else globalThis.MutationObserver = savedMO;
    }
  });
});

describe('VBService opaque origin & header case deduplication', () => {
  const realFetch = globalThis.fetch;
  const realLocationDesc = Object.getOwnPropertyDescriptor(globalThis, 'location');
  let calls;

  beforeEach(() => {
    calls = [];
    VBService._reset();
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), init });
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        async json() { return { ok: true }; },
        async text() { return '{"ok":true}'; },
      };
    };
  });

  afterEach(() => {
    VBService._reset();
    globalThis.fetch = realFetch;
    if (realLocationDesc) Object.defineProperty(globalThis, 'location', realLocationDesc);
    else delete globalThis.location;
  });

  it('falls back cleanly when location.origin is the opaque string "null"', async () => {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { origin: 'null' },
    });
    await new VBService('notify').get('/messages');
    assert.equal(calls[0].url, 'http://localhost/go/notify/messages');
  });

  it('deduplicates headers case-insensitively without colliding Content-Type and content-type', async () => {
    VBService.configure({ headers: { 'Content-Type': 'text/plain', 'X-Auth': 'old' } });
    VBService.configure({ headers: { 'x-auth': 'new' } });
    await new VBService('notify').post('/read', { ok: true });

    const headers = calls[0].init.headers;
    const ctKeys = Object.keys(headers).filter((k) => k.toLowerCase() === 'content-type');
    const authKeys = Object.keys(headers).filter((k) => k.toLowerCase() === 'x-auth');
    assert.deepEqual(ctKeys, ['content-type']);
    assert.equal(headers['content-type'], 'application/json');
    assert.deepEqual(authKeys, ['x-auth']);
    assert.equal(headers['x-auth'], 'new');
  });
});

describe('SSR bare-import safety (vb.js, bundle-registry.js)', () => {
  it('imports vb.js and bundle-registry.js without window.matchMedia', async () => {
    const savedWindow = globalThis.window;
    try {
      delete globalThis.window;
      const vbMod = await import(`../../src/lib/vb.js?ssr=${Date.now()}`);
      const regMod = await import(`../../src/lib/bundle-registry.js?ssr=${Date.now()}`);
      assert.equal(typeof vbMod.VB.effect, 'function');
      assert.equal(typeof regMod.registerComponent, 'function');
    } finally {
      if (savedWindow !== undefined) globalThis.window = savedWindow;
    }
  });
});

describe('analytics-errors-init circular rejection guard', () => {
  it('handles circular rejection objects without throwing', async () => {
    const savedWindow = globalThis.window;
    const listeners = new Map();
    try {
      globalThis.window = {
        addEventListener(type, fn) { listeners.set(type, fn); },
      };
      await import(`../../src/utils/analytics-errors-init.js?circ=${Date.now()}`);
      const handler = listeners.get('unhandledrejection');
      assert.equal(typeof handler, 'function');
      const circular = {};
      circular.self = circular;
      assert.doesNotThrow(() => handler({ reason: circular }));
      assert.doesNotThrow(() => handler({ reason: 123n }));
    } finally {
      if (savedWindow === undefined) delete globalThis.window;
      else globalThis.window = savedWindow;
    }
  });
});

describe('sanitize-html CSS hex-escape hardening', () => {
  it('blocks CSS hex escapes for position:fixed, javascript:, and expression() while allowing safe styles', () => {
    const checkStyle = (styleValue) => {
      const { document } = parseHTML(`<!doctype html><html><body><svg xmlns="http://www.w3.org/2000/svg"><rect style="${styleValue}" /></svg></body></html>`);
      const svg = document.querySelector('svg');
      sanitizeSVG(svg);
      return svg.querySelector('rect')?.getAttribute('style') ?? null;
    };

    assert.equal(checkStyle('color: red; padding: 1rem'), 'color: red; padding: 1rem');
    assert.equal(checkStyle('position:\\66 ixed'), null);
    assert.equal(checkStyle('position:\\000066ixed'), null);
    assert.equal(checkStyle('background:url(\\6a avascript:alert(1))'), null);
    assert.equal(checkStyle('width:e\\78 pression(alert(1))'), null);
    assert.equal(typeof sanitizeHTML, 'function');
  });
});

describe('back-to-top-init document capture scroll listener cleanup', () => {
  it('removes both window and document capture scroll listeners when last element is removed', async () => {
    const src = readFileSync(resolve(root, 'src/utils/back-to-top-init.js'), 'utf8');
    assert.match(src, /document\.addEventListener\('scroll', scrollListener, \{ capture: true, passive: true \}\)/);
    assert.match(src, /document\.removeEventListener\('scroll', scrollListener, \{ capture: true \}\)/);
    assert.match(src, /registerInit\(SELECTOR, enhance, \{ onRemove: unenhance \}\)/);
  });
});

describe('labs.js SoundManager deduplication', () => {
  it('VBLabs.sound reuses the canonical SoundManager singleton', () => {
    assert.equal(LabsSoundManager, SoundManager);
    assert.equal(VBLabs.sound, SoundManager);
  });
});

describe('types.d.ts, main-autoload.js, and form-coordinator.js structural contracts', () => {
  it('src/types.d.ts has no broken ./utils/text-diff.js import and declares Window.VB / form-request / theme-picker types', () => {
    const dts = readFileSync(resolve(root, 'src/types.d.ts'), 'utf8');
    assert.doesNotMatch(dts, /import\(['"]\.\/utils\/text-diff\.js['"]\)/);
    assert.match(dts, /export interface TextDiffOp/);
    assert.match(dts, /export type RequestPlan = import\(['"]\.\/lib\/form-request\.js['"]\)\.RequestPlan/);
    assert.match(dts, /themeManager\?:/);
    assert.match(dts, /vbAnalyticsConfig\?:/);
    assert.match(dts, /__vbAuthoredRoot\?:/);
    assert.match(dts, /'theme-picker': VBThemePickerElement/);
    assert.match(dts, /type VBThemeMode = 'auto' \| 'light' \| 'dark'/);
  });

  it('src/main-autoload.js aligns with main.js/main-core.js exports and boot hooks', () => {
    const autoload = readFileSync(resolve(root, 'src/main-autoload.js'), 'utf8');
    assert.match(autoload, /initStickyManager/);
    assert.match(autoload, /export \{ Analytics \}/);
    assert.match(autoload, /export \{ VB \}/);
    assert.match(autoload, /wireAnalyticsEvents\(\)/);
  });

  it('src/lib/form-coordinator.js has detached-form guards, SETTLING/NATIVE_PENDING locks, isFocusable, and no duplicate controlName', () => {
    const fc = readFileSync(resolve(root, 'src/lib/form-coordinator.js'), 'utf8');
    assert.doesNotMatch(fc, /^function controlName\(/m);
    assert.match(fc, /const SETTLING = new WeakSet\(\)/);
    assert.match(fc, /const NATIVE_PENDING = new WeakSet\(\)/);
    assert.match(fc, /all\('\[aria-invalid="true"\]'\)\.find\(isFocusable\)/);
    assert.match(fc, /all\('\[autofocus\]'\)\.find\(isFocusable\)/);
  });
});
