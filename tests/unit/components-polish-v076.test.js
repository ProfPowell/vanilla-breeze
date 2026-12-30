// @ts-nocheck -- pure Node unit tests with minimal DOM stubs
/**
 * Unit tests for v0.7.6 Web Components polish (Batches 1–3):
 * - chart-wc mergeDeep prototype pollution guard & Line.js SVG label escaping
 * - theme-picker rAF listener-leak guard, default trigger aria-label, CSS.escape
 * - calendar-wc aria-live on #monthLabel & single-render disabled-month nav
 * - data-table pre-connect .rows guard, numeric #isAlreadySorted, filtered Select-All
 * - site-map visual-mode header, same-origin aria-current, pointercancel drag-pan
 * - page-tour storage SecurityError safety, cancelable events, duplicate id stripping
 * - social-feed Mastodon hostname validation & --social-feed-height removal
 * - combo-box multi-mode reconnect, comment-thread avatar safeHref, icon-wc observer cleanup,
 *   fetch AbortController + URL validation, VBElement.raf adoption, and _ux-base removal
 *
 * Run: node --test tests/unit/components-polish-v076.test.js
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const readSrc = (rel) => readFileSync(resolve(root, rel), 'utf8');

// ── Minimal DOM helpers for pure-Node behavioral tests ───────────────

class FakeEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = Boolean(opts.bubbles);
    this.cancelable = Boolean(opts.cancelable);
    this.composed = Boolean(opts.composed);
    this.detail = opts.detail;
    this.defaultPrevented = false;
    this.target = opts.target ?? null;
    this.currentTarget = null;
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
  stopPropagation() {}
}

class FakeEventTarget {
  constructor() {
    this._listeners = new Map();
  }
  addEventListener(type, fn, opts) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
    if (opts?.signal) {
      opts.signal.addEventListener('abort', () => this.removeEventListener(type, fn), { once: true });
    }
  }
  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }
  dispatchEvent(evt) {
    evt.target = evt.target ?? this;
    evt.currentTarget = this;
    const set = this._listeners.get(evt.type);
    if (set) {
      for (const fn of [...set]) fn(evt);
    }
    return !evt.defaultPrevented;
  }
  listenerCount(type) {
    return this._listeners.get(type)?.size ?? 0;
  }
}

class FakeStyle {
  constructor() {
    this._props = new Map();
  }
  setProperty(name, value) {
    this._props.set(name, String(value));
  }
  getPropertyValue(name) {
    return this._props.get(name) ?? '';
  }
  removeProperty(name) {
    this._props.delete(name);
  }
}

class FakeElement extends FakeEventTarget {
  constructor(tag = 'div') {
    super();
    this.tagName = tag.toUpperCase();
    this.localName = tag.toLowerCase();
    this.nodeType = 1;
    this._attrs = new Map();
    this.children = [];
    this.childNodes = this.children;
    this.parentElement = null;
    this.parentNode = null;
    this.isConnected = false;
    this.className = '';
    this.textContent = '';
    this.style = new FakeStyle();
    this.dataset = new Proxy({}, {
      get: (_t, prop) => {
        const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        return this._attrs.get(attr);
      },
      set: (_t, prop, val) => {
        const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        this._attrs.set(attr, String(val));
        return true;
      },
      deleteProperty: (_t, prop) => {
        const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        this._attrs.delete(attr);
        return true;
      },
    });
    this.classList = {
      _set: new Set(),
      add: (...cls) => cls.forEach((c) => this.classList._set.add(c)),
      remove: (...cls) => cls.forEach((c) => this.classList._set.delete(c)),
      contains: (c) => this.classList._set.has(c),
      toggle: (c, force) => (force === undefined
        ? (this.classList._set.has(c) ? this.classList._set.delete(c) : this.classList._set.add(c))
        : (force ? this.classList._set.add(c) : this.classList._set.delete(c))),
    };
  }
  get id() { return this.getAttribute('id') || ''; }
  set id(val) { this.setAttribute('id', val); }
  get firstChild() { return this.children[0] ?? null; }
  hasAttribute(name) { return this._attrs.has(name); }
  getAttribute(name) { return this._attrs.get(name) ?? null; }
  setAttribute(name, val) { this._attrs.set(name, String(val)); }
  removeAttribute(name) { this._attrs.delete(name); }
  appendChild(child) {
    if (child.parentNode) child.remove?.();
    child.parentNode = this;
    child.parentElement = this;
    child.isConnected = this.isConnected;
    this.children.push(child);
    return child;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (typeof n === 'string') {
        this.textContent += n;
      } else if (n) {
        this.appendChild(n);
      }
    }
  }
  prepend(...nodes) {
    for (const n of [...nodes].reverse()) {
      if (typeof n !== 'string' && n) {
        n.parentNode = this;
        n.parentElement = this;
        n.isConnected = this.isConnected;
        this.children.unshift(n);
      }
    }
  }
  insertBefore(child, ref) {
    child.parentNode = this;
    child.parentElement = this;
    child.isConnected = this.isConnected;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx === -1) this.children.push(child);
    else this.children.splice(idx, 0, child);
    return child;
  }
  replaceChildren(...nodes) {
    this.children.length = 0;
    this.append(...nodes);
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx !== -1) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
    this.parentElement = null;
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  focus() {}
  closest() { return null; }
  matches() { return false; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { top: 0, left: 0, bottom: 20, right: 20, width: 20, height: 20 }; }
}

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

function installBaseGlobals() {
  const registry = new Map();
  setGlobal('Element', FakeElement);
  setGlobal('HTMLElement', FakeElement);
  setGlobal('Node', FakeElement);
  setGlobal('CustomEvent', FakeEvent);
  setGlobal('Event', FakeEvent);
  setGlobal('customElements', {
    get: (name) => registry.get(name),
    define: (name, cls) => registry.set(name, cls),
  });
  setGlobal('CSS', {
    escape: (s) => String(s).replace(/([^\w-])/g, '\\$1'),
    supports: () => false,
  });
  setGlobal('location', {
    href: 'https://example.test/docs/guide/',
    origin: 'https://example.test',
    pathname: '/docs/guide/',
    search: '',
  });
  setGlobal('window', Object.assign(new FakeEventTarget(), {
    location: globalThis.location,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  }));
  setGlobal('document', Object.assign(new FakeEventTarget(), {
    baseURI: 'https://example.test/docs/guide/',
    readyState: 'complete',
    activeElement: null,
    body: new FakeElement('body'),
    documentElement: new FakeElement('html'),
    createElement: (tag) => new FakeElement(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
  }));
  return { registry };
}

// ── 1. chart-wc: mergeDeep prototype pollution & Line.js escaping ────

describe('chart-wc security polish', () => {
  beforeEach(() => {
    installBaseGlobals();
  });

  it('mergeDeep ignores __proto__, constructor, and prototype keys', async () => {
    const { mergeDeep } = await import(`../../src/web-components/chart-wc/logic.js?t=${Date.now()}`);
    const payload = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted2":true}},"prototype":{"polluted3":true},"nested":{"__proto__":{"polluted4":true},"ok":42}}',
    );
    const target = { existing: 1 };
    const merged = mergeDeep(target, payload);

    assert.equal(({}).polluted, undefined, 'Object.prototype must not be polluted via __proto__');
    assert.equal(({}).polluted2, undefined, 'Object.prototype must not be polluted via constructor.prototype');
    assert.equal(({}).polluted3, undefined, 'Object.prototype must not be polluted via prototype');
    assert.equal(({}).polluted4, undefined, 'Object.prototype must not be polluted via nested __proto__');
    assert.equal(merged.existing, 1);
    assert.equal(merged.nested.ok, 42);
  });

  it('Line.js escapes SVG node labels with escapeHtml()', async () => {
    const { LineChart } = await import(`../../src/web-components/chart-wc/svc/charts/Line.js?t=${Date.now()}`);
    const src = readSrc('src/web-components/chart-wc/svc/charts/Line.js');
    assert.match(src, /textNode\.innerHTML\s*=\s*escapeHtml\(value\)/);
    assert.equal(typeof LineChart, 'function');
  });
});

// ── 2. social-feed: Mastodon hostname validation & --social-feed-height

describe('social-feed Mastodon validation & height cleanup', () => {
  it('rejects malicious Mastodon instance hostnames before calling fetch', async () => {
    const { fetchAccountPage } = await import('../../src/web-components/social-feed/fetch.js');
    let fetchCalls = 0;
    const mockFetch = async () => {
      fetchCalls++;
      return { ok: true, status: 200, json: async () => ({ id: '1' }) };
    };

    const badHandles = [
      '@user@evil.com/path',
      '@user@evil.com?x=1',
      '@user@evil.com#frag',
      '@user@user:pass@evil.com',
      '@user@evil .com',
      '@user@..evil.com',
      '@user@evil..com',
      '@user@.evil.com',
      '@user@evil.com.',
      '@user@',
      'no-at-sign',
    ];

    for (const handle of badHandles) {
      await assert.rejects(
        () => fetchAccountPage({ key: 'm', service: 'mastodon', handle }, { fetch: mockFetch }),
        /Bad Mastodon handle/,
        `must reject handle: ${handle}`,
      );
    }
    assert.equal(fetchCalls, 0, 'fetch must never be invoked for invalid Mastodon hosts');
  });

  it('accepts valid Mastodon hostnames (with optional port)', async () => {
    const { fetchAccountPage } = await import('../../src/web-components/social-feed/fetch.js');
    const urls = [];
    const mockFetch = async (url) => {
      urls.push(url);
      if (url.includes('/lookup')) return { ok: true, status: 200, json: async () => ({ id: '42' }) };
      return { ok: true, status: 200, json: async () => [] };
    };

    const res = await fetchAccountPage(
      { key: 'm', service: 'mastodon', handle: '@alice@social.example:8443' },
      { fetch: mockFetch },
    );
    assert.equal(res.done, true);
    assert.equal(urls[0], 'https://social.example:8443/api/v1/accounts/lookup?acct=alice');
    assert.match(urls[1], /^https:\/\/social\.example:8443\/api\/v1\/accounts\/42\/statuses/);
  });

  it('removes --social-feed-height when height attribute is removed', () => {
    const src = readSrc('src/web-components/social-feed/logic.js');
    assert.match(src, /else if \(this\.#appliedHeight\)[\s\S]*?this\.style\.removeProperty\('--social-feed-height'\)/);
  });
});

// ── 3. theme-picker: rAF leak fix, button aria-label, CSS.escape ─────

describe('theme-picker polish', () => {
  it('uses this.raf(), guards !#isOpen before window listeners, sets button aria-label, and escapes selectors', () => {
    const src = readSrc('src/web-components/theme-picker/logic.js');

    // No raw requestAnimationFrame
    assert.doesNotMatch(src, /\brequestAnimationFrame\s*\(/);
    assert.match(src, /this\.raf\(\(\)\s*=>\s*\{\s*if\s*\(!this\.#isOpen\s*\|\|\s*!this\.#panel\)\s*return;/);

    // Guard appears before window.addEventListener('scroll' / 'resize')
    const rafStart = src.indexOf('this.raf(() => {');
    const guardPos = src.indexOf('if (!this.#isOpen || !this.#panel) return;', rafStart);
    const scrollPos = src.indexOf("window.addEventListener('scroll'", rafStart);
    assert.ok(rafStart !== -1 && guardPos !== -1 && scrollPos !== -1);
    assert.ok(guardPos < scrollPos, 'open/panel guard must execute before attaching window scroll/resize listeners');

    // aria-label on default trigger <button> directly
    assert.match(src, /this\.#trigger\.setAttribute\('aria-label',\s*this\.#label\('trigger'\)\)/);

    // CSS.escape on mode & brand selectors
    assert.match(src, /CSS\.escape/);
    assert.match(src, /input\[data-field="mode"\]\[value="\$\{escapeSelectorValue\(mode\)\}"\]/);
    assert.match(src, /input\[data-field="brand"\]\[value="\$\{escapeSelectorValue\(brand\)\}"\]/);
  });
});

// ── 4. calendar-wc: aria-live & disabled-month keyboard nav ──────────

describe('calendar-wc polish', () => {
  it('places aria-live="polite" on #monthLabel instead of #titleContainer', () => {
    const src = readSrc('src/web-components/calendar-wc/logic.js');
    assert.doesNotMatch(src, /#titleContainer\.setAttribute\('aria-live'/);
    assert.match(src, /this\.#monthLabel\.setAttribute\('aria-live',\s*'polite'\)/);
  });

  it('skips disabled dates without calling #renderMonth() inside the search loop and emits calendar:navigate', () => {
    const src = readSrc('src/web-components/calendar-wc/logic.js');
    const loopStart = src.indexOf('for (let tries = 0; tries < 366;');
    assert.ok(loopStart !== -1);
    const loopBody = src.slice(loopStart, loopStart + 1200);
    assert.match(loopBody, /if\s*\(!this\.#isSelectable\(newDate\)\)\s*continue;/);
    const skipIdx = loopBody.indexOf('!this.#isSelectable(newDate)');
    const renderIdx = loopBody.indexOf('this.#renderMonth()');
    const navIdx = loopBody.indexOf("'calendar:navigate'");
    assert.ok(skipIdx < renderIdx, 'disabled dates must be skipped before calling #renderMonth()');
    assert.ok(renderIdx < navIdx, 'calendar:navigate must fire after shifting view');
  });
});

// ── 5. data-table: pre-connect .rows, numeric sort, filtered Select-All

describe('data-table polish', () => {
  it('guards .rows setter before connect without throwing', async () => {
    installBaseGlobals();
    const { DataTable } = await import(`../../src/web-components/data-table/logic.js?t=${Date.now()}`);
    const dt = new DataTable();
    assert.doesNotThrow(() => {
      dt.rows = [{ id: '1', name: 'Alpha' }, { id: '2', name: 'Beta' }];
    });
    assert.deepEqual(dt.rows, [{ id: '1', name: 'Alpha' }, { id: '2', name: 'Beta' }]);
  });

  it('aligns #isAlreadySorted() with numeric + base sensitivity and excludes [data-state-hidden] from Select-All', () => {
    const src = readSrc('src/web-components/data-table/logic.js');
    assert.match(
      src,
      /#isAlreadySorted[\s\S]*?getCollator\(getLocale\(this\),\s*\{\s*numeric:\s*true,\s*sensitivity:\s*'base'\s*\}\)/,
    );
    assert.match(
      src,
      /#handleSelectAllChange[\s\S]*?querySelectorAll\('tr\[data-selectable\]:not\(\[data-state-hidden\]\)'\)/,
    );
    assert.match(
      src,
      /#syncSelectionState[\s\S]*?querySelectorAll\('tr\[data-selectable\]:not\(\[data-state-hidden\]\)'\)/,
    );
  });
});

// ── 6. site-map: visual Collapse-all, same-origin aria-current, pointercancel

describe('site-map polish', () => {
  it('omits Collapse all in visual mode, checks origin in #markCurrentPage, and handles pointercancel', () => {
    const src = readSrc('src/web-components/site-map/logic.js');
    assert.match(src, /if\s*\(this\.dataset\.view\s*!==\s*'visual'\)/);
    assert.match(src, /parsed\.origin\s*===\s*window\.location\.origin\s*&&\s*parsed\.pathname\s*===\s*current/);
    assert.match(src, /this\.listen\(window,\s*'pointercancel',\s*endDrag\)/);
  });

  it('#markCurrentPage does not mark external links with matching pathname as aria-current="page"', async () => {
    installBaseGlobals();
    const { SiteMap } = await import(`../../src/web-components/site-map/logic.js?t=${Date.now()}`);
    const sm = new SiteMap();

    const sameOriginLink = new FakeElement('a');
    sameOriginLink.setAttribute('href', '/docs/guide/');
    const externalLink = new FakeElement('a');
    externalLink.setAttribute('href', 'https://other.example/docs/guide/');

    sm.querySelectorAll = (sel) => (sel === 'a' ? [sameOriginLink, externalLink] : []);
    sm.querySelector = () => null;
    sm.isConnected = true;
    sm.connectedCallback();

    assert.equal(sameOriginLink.getAttribute('aria-current'), 'page');
    assert.equal(externalLink.getAttribute('aria-current'), null, 'external link must not be marked aria-current');
  });
});

// ── 7. page-tour: storage SecurityError, cancelable events, duplicate IDs

describe('page-tour polish', () => {
  it('does not throw when sessionStorage/localStorage access throws SecurityError', async () => {
    installBaseGlobals();
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() { throw new Error('SecurityError: storage denied'); },
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new Error('SecurityError: storage denied'); },
    });

    const { PageTour } = await import(`../../src/web-components/page-tour/logic.js?t=${Date.now()}`);
    const tour = new PageTour();
    assert.doesNotThrow(() => tour.reset());
  });

  it('honors preventDefault() on cancelable tour:* events and strips duplicate ids on clone', () => {
    const src = readSrc('src/web-components/page-tour/logic.js');
    assert.match(src, /if\s*\(!this\.#dispatch\('tour:start'/);
    assert.match(src, /if\s*\(!this\.#dispatch\('tour:step'/);
    assert.match(src, /if\s*\(!this\.#dispatch\('tour:action'/);
    assert.match(src, /if\s*\(!this\.#dispatch\('tour:complete'/);
    assert.match(src, /return\s+this\.dispatchEvent\(new\s+CustomEvent\(name,\s*\{\s*bubbles:\s*true,\s*cancelable,\s*detail\s*\}\)\)/);
    assert.match(src, /clone\.removeAttribute\('id'\)/);
    assert.match(src, /clone\.querySelectorAll\('\[id\]'\)/);
  });
});

// ── 8. Cross-component hygiene (Batch 1–3 contracts) ─────────────────

describe('Batch 1–3 cross-component hygiene contracts', () => {
  it('_ux-base.js is deleted', () => {
    assert.equal(existsSync(resolve(root, 'src/web-components/_ux-base.js')), false);
  });

  it('no VBElement web component uses raw requestAnimationFrame or cancelAnimationFrame', () => {
    const wcDir = resolve(root, 'src/web-components');
    const offenders = [];
    for (const entry of readdirSync(wcDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      let src;
      try {
        src = readFileSync(resolve(wcDir, entry.name, 'logic.js'), 'utf8');
      } catch {
        continue;
      }
      if (!src.includes('extends VBElement')) continue;
      if (/\b(?:requestAnimationFrame|cancelAnimationFrame)\s*\(/.test(src)) {
        offenders.push(`${entry.name}/logic.js`);
      }
    }
    assert.deepEqual(offenders, [], 'all VBElement components must use this.raf() / this.cancelRaf()');
  });

  it('all src-fetching components use AbortController aborted in teardown() and protocol/origin validation', () => {
    const files = [
      'src/web-components/diagram-wc/logic.js',
      'src/web-components/site-index/logic.js',
      'src/web-components/site-map/logic.js',
      'src/web-components/flow-diagram/logic.js',
      'src/web-components/glossary-wc/logic.js',
      'src/web-components/time-index/logic.js',
      'src/web-components/topic-map/logic.js',
      'src/web-components/trust-filter/logic.js',
    ];
    for (const rel of files) {
      const src = readSrc(rel);
      assert.match(src, /new AbortController\(\)/, `${rel} must create an AbortController`);
      assert.match(src, /#abortController\?\.abort\(\)/, `${rel} must abort in-flight fetches`);
      assert.match(src, /parsed\.protocol\s*!==\s*'http:'\s*&&\s*parsed\.protocol\s*!==\s*'https:'/, `${rel} must validate http(s) protocol`);
      assert.match(src, /parsed\.origin\s*!==\s*location\.origin/, `${rel} must enforce same-origin by default`);
    }

    const mdSrc = readSrc('src/web-components/markdown-viewer/logic.js');
    assert.match(mdSrc, /teardown\(\)\s*\{\s*this\.#renderId\+\+;/);
    assert.match(mdSrc, /const pingUrl = this\.#resolveUrl\(ping\)/);
  });

  it('combo-box preserves multi-mode aria-selected, comment-thread validates avatar, icon-wc disconnects observer', () => {
    const cbSrc = readSrc('src/web-components/combo-box/logic.js');
    assert.match(cbSrc, /new Set\(this\.#selectedTags\.map\(t => t\.value\)\)/);

    const ctSrc = readSrc('src/web-components/comment-thread/logic.js');
    assert.match(ctSrc, /const avatar = safeHref\(comment\.dataset\.authorAvatar\)/);

    const iconSrc = readSrc('src/web-components/icon-wc/icon-wc.js');
    assert.match(iconSrc, /if\s*\(IconWc\.#instances\.size\s*===\s*0\s*&&\s*IconWc\.#observer\)/);
  });

  it('api.json includes glossary-wc lang and pager-wc paged:goto / paged:loadmore', () => {
    const glossaryApi = JSON.parse(readSrc('src/web-components/glossary-wc/api.json'));
    assert.ok(glossaryApi.attributes.some((a) => a.name === 'lang'), 'glossary-wc api.json must document lang');

    const pagerApi = JSON.parse(readSrc('src/web-components/pager-wc/api.json'));
    const eventNames = pagerApi.events.map((e) => e.name);
    assert.ok(eventNames.includes('paged:goto'), 'pager-wc api.json must document paged:goto');
    assert.ok(eventNames.includes('paged:loadmore'), 'pager-wc api.json must document paged:loadmore');
  });
});
