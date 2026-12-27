// @ts-nocheck -- pure Node unit tests with minimal DOM stubs
/**
 * Unit tests for hardened runtime, lifecycle, analytics, bot-protection,
 * and shared init-registry contracts:
 * - VBElement.raf / cancelRaf, _reinit() cleanup, aborted setup cleanup,
 *   :upgraded isConnected guard, and setState() safety
 * - Analytics disabled-by-default zero side effects, upgradeable init(),
 *   beacon-only outbound link wiring, document.body guard, getStatus()
 * - Entrypoint defaults & observability gating (src/main.js, src/main-core.js)
 * - bot-protection.js AT/autofill non-blocking, honeypot hard-blocking,
 *   aria-live verification notice, and vb:rerender signal transfer
 * - _init-registry.js SSR safety, multi-handler per selector, onRemove,
 *   onAttribute, and onFormReset
 *
 * Run: node --test tests/unit/vb-element-analytics.test.js
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const readSrc = (rel) => readFileSync(resolve(root, rel), 'utf8');

// ── Minimal EventTarget / Element harness ────────────────────────────

class FakeEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = Boolean(opts.bubbles);
    this.cancelable = Boolean(opts.cancelable);
    this.detail = opts.detail;
    this.defaultPrevented = false;
    this.target = opts.target ?? null;
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
}

class FakeEventTarget {
  constructor() {
    this._listeners = new Map();
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }
  dispatchEvent(evt) {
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

class FakeHTMLElement extends FakeEventTarget {
  constructor() {
    super();
    this._attrs = new Map();
    this.isConnected = false;
    this.localName = 'test-el';
  }
  hasAttribute(name) { return this._attrs.has(name); }
  getAttribute(name) { return this._attrs.get(name) ?? null; }
  setAttribute(name, val) { this._attrs.set(name, String(val)); }
  removeAttribute(name) { this._attrs.delete(name); }
}

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

// ── 1. VBElement lifecycle, raf/cancelRaf, & _reinit() ───────────────

describe('VBElement lifecycle, raf/cancelRaf, & _reinit()', () => {
  let VBElement;

  beforeEach(async () => {
    setGlobal('HTMLElement', FakeHTMLElement);
    setGlobal('CustomEvent', FakeEvent);
    ({ VBElement } = await import(`../../src/lib/vb-element.js?t=${Date.now()}-${Math.random()}`));
  });

  it('_reinit() drains tracked listeners, runs teardown/setup, and keeps data-upgraded', () => {
    const target = new FakeEventTarget();
    let clicks = 0;
    let teardowns = 0;

    class DemoEl extends VBElement {
      setup() {
        this.listen(target, 'click', () => { clicks++; });
        return true;
      }
      teardown() {
        teardowns++;
      }
    }

    const el = new DemoEl();
    el.isConnected = true;
    el.connectedCallback();
    assert.equal(el.hasAttribute('data-upgraded'), true);
    assert.equal(target.listenerCount('click'), 1);

    // Repeated _reinit() must NOT leak or duplicate listeners
    for (let i = 0; i < 5; i++) {
      el._reinit();
      assert.equal(el.hasAttribute('data-upgraded'), true);
      assert.equal(target.listenerCount('click'), 1);
    }
    assert.equal(teardowns, 5);

    target.dispatchEvent(new FakeEvent('click'));
    assert.equal(clicks, 1, 'listener fired exactly once after 5 _reinit() calls');
  });

  it('cleans up listeners and frames registered before setup() returns false', () => {
    const target = new FakeEventTarget();
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;
    let nextId = 1;
    const cancelled = [];

    setGlobal('requestAnimationFrame', () => nextId++);
    setGlobal('cancelAnimationFrame', (id) => cancelled.push(id));

    try {
      class AbortingEl extends VBElement {
        setup() {
          this.listen(target, 'click', () => {});
          this.raf(() => {});
          return false;
        }
      }

      const el = new AbortingEl();
      el.isConnected = true;
      el.connectedCallback();
      assert.equal(el.hasAttribute('data-upgraded'), false);
      assert.equal(target.listenerCount('click'), 0, 'aborted setup leaked no listeners');
      assert.equal(cancelled.length, 1, 'aborted setup cancelled pending raf');

      el._reinit();
      assert.equal(el.hasAttribute('data-upgraded'), false);
      assert.equal(target.listenerCount('click'), 0, 'aborted _reinit leaked no listeners');
      assert.equal(cancelled.length, 2, 'aborted _reinit cancelled pending raf');
    } finally {
      if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
      else setGlobal('requestAnimationFrame', prevRaf);
      if (prevCancelRaf === undefined) delete globalThis.cancelAnimationFrame;
      else setGlobal('cancelAnimationFrame', prevCancelRaf);
    }
  });

  it('no web component registers this.listen()/this.raf() synchronously before returning false from setup()', () => {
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
      const lines = src.split('\n');
      let inSetup = false;
      let depth = 0;
      let sawTracked = false;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!inSetup && /^\s*setup\s*\(\s*\)\s*\{/.test(line)) {
          inSetup = true;
          sawTracked = false;
          depth = (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
          if (depth <= 0) inSetup = false;
          continue;
        }
        if (!inSetup) continue;
        const code = line.replace(/\/\/.*$/, '');
        // Only count synchronous top-level/conditional calls before return false
        // (calls inside async .then(...) callbacks execute after setup() returns)
        if (depth === 1 && /\bthis\.(listen|raf)\s*\(/.test(code)) sawTracked = true;
        if (depth === 1 && /\breturn\s+false\b/.test(code) && sawTracked) {
          offenders.push(`${entry.name}/logic.js:${i + 1}`);
        }
        depth += (code.match(/\{/g) || []).length - (code.match(/\}/g) || []).length;
        if (depth <= 0) inSetup = false;
      }
    }

    assert.deepEqual(
      offenders,
      [],
      'components returning false from setup() must not rely on sync this.listen()/this.raf() (VBElement clears them)',
    );
  });

  it('guards :upgraded microtask with isConnected', async () => {
    class FastDisconnectEl extends VBElement {}

    const el = new FastDisconnectEl();
    let upgradedFired = false;
    el.addEventListener('test-el:upgraded', () => { upgradedFired = true; });

    el.isConnected = true;
    el.connectedCallback();
    // Disconnect synchronously before microtask flushes
    el.isConnected = false;
    el.disconnectedCallback();

    await Promise.resolve();
    assert.equal(upgradedFired, false, ':upgraded must not fire after disconnect');

    // Connected element still fires :upgraded
    const el2 = new FastDisconnectEl();
    let upgraded2 = false;
    el2.addEventListener('test-el:upgraded', () => { upgraded2 = true; });
    el2.isConnected = true;
    el2.connectedCallback();
    await Promise.resolve();
    assert.equal(upgraded2, true, ':upgraded fires when still connected');
  });

  it('setState() does not throw when ElementInternals or states are unsupported', () => {
    class StateEl extends VBElement {}

    // Case 1: attachInternals missing
    const el1 = new StateEl();
    assert.doesNotThrow(() => el1.setState('open', true));

    // Case 2: states.add throws for both standard and legacy --name
    const el2 = new StateEl();
    el2.attachInternals = () => ({
      states: {
        add() { throw new Error('unsupported'); },
        delete() { throw new Error('unsupported'); },
      },
    });
    assert.doesNotThrow(() => el2.setState('open', true));
    assert.doesNotThrow(() => el2.setState('open', false));
  });

  it('raf() fires while connected, skips if detached, and auto-cancels on disconnect/_reinit/cancelRaf', () => {
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;

    let nextId = 1;
    const scheduled = new Map();
    const cancelled = [];

    setGlobal('requestAnimationFrame', (cb) => {
      const id = nextId++;
      scheduled.set(id, cb);
      return id;
    });
    setGlobal('cancelAnimationFrame', (id) => {
      cancelled.push(id);
      scheduled.delete(id);
    });

    const flushFrame = (id, time = 16) => {
      const cb = scheduled.get(id);
      if (cb) {
        scheduled.delete(id);
        cb(time);
      }
    };

    try {
      class RafEl extends VBElement {}

      // 1. Fires while connected
      const el1 = new RafEl();
      el1.isConnected = true;
      el1.connectedCallback();
      const seen = [];
      const id1 = el1.raf((t) => seen.push(t));
      assert.equal(scheduled.has(id1), true);
      flushFrame(id1, 42);
      assert.deepEqual(seen, [42], 'raf callback fires with timestamp while connected');

      // 2. Auto-cancels on disconnectedCallback()
      const el2 = new RafEl();
      el2.isConnected = true;
      el2.connectedCallback();
      let el2Fired = false;
      const id2 = el2.raf(() => { el2Fired = true; });
      el2.isConnected = false;
      el2.disconnectedCallback();
      assert.ok(cancelled.includes(id2), 'disconnectedCallback cancels pending raf');
      assert.equal(scheduled.has(id2), false);
      flushFrame(id2, 32);
      assert.equal(el2Fired, false, 'cancelled raf does not fire after disconnect');

      // 3. Auto-cancels on _reinit()
      const el3 = new RafEl();
      el3.isConnected = true;
      el3.connectedCallback();
      let el3Fired = false;
      const id3 = el3.raf(() => { el3Fired = true; });
      el3._reinit();
      assert.ok(cancelled.includes(id3), '_reinit() cancels pending raf');
      assert.equal(scheduled.has(id3), false);
      flushFrame(id3, 48);
      assert.equal(el3Fired, false, 'cancelled raf does not fire after _reinit');

      // 4. Skips callback if element became detached before frame runs
      const el4 = new RafEl();
      el4.isConnected = true;
      el4.connectedCallback();
      let el4Fired = false;
      const id4 = el4.raf(() => { el4Fired = true; });
      el4.isConnected = false;
      flushFrame(id4, 64);
      assert.equal(el4Fired, false, 'raf skips callback when element is no longer connected');

      // 5. Explicit cancelRaf() cancels pending frame and ignores null/undefined/unknown IDs
      const el5 = new RafEl();
      el5.isConnected = true;
      el5.connectedCallback();
      let el5Fired = false;
      const id5 = el5.raf(() => { el5Fired = true; });
      el5.cancelRaf(id5);
      assert.ok(cancelled.includes(id5), 'cancelRaf cancels tracked raf ID');
      assert.equal(scheduled.has(id5), false);
      flushFrame(id5, 80);
      assert.equal(el5Fired, false, 'explicitly cancelled raf does not fire');
      assert.doesNotThrow(() => el5.cancelRaf(null));
      assert.doesNotThrow(() => el5.cancelRaf(undefined));
      assert.doesNotThrow(() => el5.cancelRaf(9999));
    } finally {
      if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
      else setGlobal('requestAnimationFrame', prevRaf);
      if (prevCancelRaf === undefined) delete globalThis.cancelAnimationFrame;
      else setGlobal('cancelAnimationFrame', prevCancelRaf);
    }
  });
});

// ── 2. Analytics disabled-by-default & upgradeable init() ────────────

function installAnalyticsEnv({ hasBody = true } = {}) {
  const sessionStore = new Map();
  const docListeners = [];
  const winListeners = [];
  const beacons = [];
  let observerCount = 0;

  const origPushState = () => {};
  const origReplaceState = () => {};
  const externalLink = new FakeHTMLElement();
  externalLink.hostname = 'external.example';
  externalLink.href = 'https://external.example/page';
  externalLink.closest = () => null;

  const win = {
    addEventListener: (type, fn) => winListeners.push({ type, fn }),
  };
  win.top = win;
  win.self = win;

  setGlobal('CustomEvent', FakeEvent);
  setGlobal('sessionStorage', {
    getItem: (k) => sessionStore.has(k) ? sessionStore.get(k) : null,
    setItem: (k, v) => sessionStore.set(k, String(v)),
    removeItem: (k) => sessionStore.delete(k),
    clear: () => sessionStore.clear(),
  });
  setGlobal('navigator', {
    sendBeacon: (url, blob) => {
      beacons.push({ url, body: blob?.parts?.join('') ?? '' });
      return true;
    },
    userAgent: 'node-test',
    globalPrivacyControl: false,
    doNotTrack: '0',
  });
  setGlobal('location', { pathname: '/page', search: '', hostname: 'site.test' });
  setGlobal('document', {
    body: hasBody ? {} : null,
    documentElement: {
      dataset: { theme: 'swiss' },
      hasAttribute: () => false,
    },
    referrer: '',
    querySelectorAll: (sel) => sel === 'a[href^="http"]' ? [externalLink] : [],
    addEventListener: (type, fn) => docListeners.push({ type, fn }),
    dispatchEvent: () => true,
    visibilityState: 'visible',
  });
  setGlobal('window', win);
  setGlobal('history', { pushState: origPushState, replaceState: origReplaceState });
  setGlobal('MutationObserver', class {
    constructor() { observerCount++; }
    observe() {}
    disconnect() {}
  });
  setGlobal('Blob', class Blob {
    constructor(parts) { this.parts = parts; }
  });

  // Reset global runtime registry between fresh module imports
  delete globalThis[Symbol.for('vanilla-breeze.analytics')];

  return {
    docListeners,
    winListeners,
    beacons,
    externalLink,
    origPushState,
    origReplaceState,
    getObserverCount: () => observerCount,
  };
}

describe('Analytics disabled-by-default & upgradeable init()', () => {
  it('disabled transport has zero side effects (no history patch, no listeners, no observer)', async () => {
    const env = installAnalyticsEnv();
    const { Analytics, getAnalyticsRuntime } = await import(`../../src/lib/analytics.js?disabled=${Date.now()}`);

    Analytics.init({ siteId: 'default', transport: 'disabled' });

    assert.equal(Analytics.config.transport, 'disabled');
    assert.equal(Analytics.config.autoOutboundLinks, false);
    assert.equal(globalThis.history.pushState, env.origPushState, 'history.pushState must not be patched');
    assert.equal(globalThis.history.replaceState, env.origReplaceState, 'history.replaceState must not be patched');
    assert.equal(env.docListeners.length, 0, 'no document listeners when disabled');
    assert.equal(env.winListeners.length, 0, 'no window listeners when disabled');
    assert.equal(env.getObserverCount(), 0, 'no MutationObserver when disabled');
    assert.equal(env.externalLink.hasAttribute('data-vb-analytics-wired'), false);
    assert.equal(Analytics.getStatus().initialized, true);
    assert.equal(Analytics.getStatus().active, false);
    assert.equal(getAnalyticsRuntime(), Analytics);

    Analytics.track('test.noop', {});
    assert.equal(env.beacons.length, 0);
  });

  it('allows upgrading from disabled -> beacon and is strictly idempotent once active', async () => {
    const env = installAnalyticsEnv();
    const { Analytics } = await import(`../../src/lib/analytics.js?upgrade=${Date.now()}`);

    // Initial disabled boot (default library boot)
    Analytics.init({ siteId: 'default', transport: 'disabled' });
    assert.equal(env.docListeners.length, 0);

    // Second disabled call does NOT overwrite config
    Analytics.init({ siteId: 'other-disabled' });
    assert.equal(Analytics.config.siteId, 'default');

    // Consumer upgrades to active beacon transport
    Analytics.init({ siteId: 'my-app', transport: 'beacon', endpoint: '/collect' });
    assert.equal(Analytics.config.siteId, 'my-app');
    assert.equal(Analytics.config.transport, 'beacon');
    assert.equal(Analytics.getStatus().active, true);
    assert.notEqual(globalThis.history.pushState, env.origPushState, 'history.pushState patched once active');
    assert.ok(env.docListeners.length > 0, 'document listeners attached on activation');
    assert.equal(env.getObserverCount(), 1, 'MutationObserver attached for outbound links on beacon');
    assert.equal(env.externalLink.hasAttribute('data-vb-analytics-wired'), true);
    assert.equal(env.beacons.length, 1, 'initial page.view beacon sent');
    assert.equal(Analytics.getStatus().sent, 1);

    // Subsequent init() once active is strictly idempotent
    const listenerCountBefore = env.docListeners.length;
    Analytics.init({ siteId: 'ignored', transport: 'console' });
    assert.equal(Analytics.config.siteId, 'my-app');
    assert.equal(Analytics.config.transport, 'beacon');
    assert.equal(env.docListeners.length, listenerCountBefore);
  });

  it('console transport does NOT wire outbound ping or MutationObserver', async () => {
    const env = installAnalyticsEnv();
    const { Analytics } = await import(`../../src/lib/analytics.js?console=${Date.now()}`);

    Analytics.init({ siteId: 'dev-app', transport: 'console', autoPageView: false });

    assert.equal(Analytics.config.transport, 'console');
    assert.equal(Analytics.config.autoOutboundLinks, false);
    assert.equal(env.getObserverCount(), 0, 'no MutationObserver under console transport');
    assert.equal(env.externalLink.hasAttribute('data-vb-analytics-wired'), false);
    assert.equal(env.externalLink.hasAttribute('ping'), false, 'no ping attribute under console transport');
  });

  it('guards MutationObserver with document.body check when beacon runs before body exists', async () => {
    const env = installAnalyticsEnv({ hasBody: false });
    const { Analytics } = await import(`../../src/lib/analytics.js?nobody=${Date.now()}`);

    assert.doesNotThrow(() => {
      Analytics.init({ siteId: 'early', transport: 'beacon', autoPageView: false });
    });
    assert.equal(env.getObserverCount(), 0, 'no MutationObserver when document.body is null');
  });

  it('entrypoints default to disabled/default and gate observability imports', () => {
    for (const rel of ['src/main.js', 'src/main-core.js']) {
      const src = readSrc(rel);
      assert.doesNotMatch(src, /siteId:.*'vb-docs'/, `${rel} must not hardcode siteId 'vb-docs'`);
      assert.doesNotMatch(src, /transport:.*'console'/, `${rel} must not default transport to 'console'`);
      assert.match(src, /transport:\s*globalThis\.vbAnalyticsConfig\?\.transport\s*\?\?\s*'disabled'/);
      assert.match(src, /siteId:\s*globalThis\.vbAnalyticsConfig\?\.siteId\s*\?\?\s*'default'/);
      assert.match(src, /if\s*\(analyticsConfig\.transport\s*!==\s*'disabled'\)/);
    }
  });
});

// ── 3. bot-protection.js AT/autofill safety & rerender transfer ──────

describe('bot-protection.js AT/autofill safety', () => {
  function makeFakeForm({ honeypotValue = '', emailValue = 'user@example.com', sitekey = '' } = {}) {
    const form = new FakeHTMLElement();
    form.dataset = sitekey ? { turnstileSitekey: sitekey } : {};
    form.children = [];

    const honeypot = { value: honeypotValue, dataset: { honeypot: '' } };
    const emailInput = { value: emailValue, dataset: {} };
    let scoreField = null;
    let noticeField = null;

    form.querySelector = (sel) => {
      if (sel === '[data-honeypot]') return honeypot;
      if (sel === '[data-bot-score-field]') return scoreField;
      if (sel === '[data-bot-notice]') return noticeField;
      if (sel === '.cf-turnstile') return null;
      return null;
    };
    form.querySelectorAll = () => [emailInput, honeypot];
    form.appendChild = (child) => {
      if (child.dataset?.botScoreField !== undefined) scoreField = child;
      if (child.dataset?.botNotice !== undefined) noticeField = child;
      form.children.push(child);
      return child;
    };

    return {
      form,
      getScoreField: () => scoreField,
      getNoticeField: () => noticeField,
    };
  }

  beforeEach(() => {
    setGlobal('CustomEvent', FakeEvent);
    setGlobal('navigator', { maxTouchPoints: 0 });
    setGlobal('document', {
      head: { dataset: {}, appendChild() {} },
      querySelector: () => null,
      createElement: (tag) => {
        const el = new FakeHTMLElement();
        el.tagName = tag.toUpperCase();
        el.dataset = {};
        el.textContent = '';
        return el;
      },
    });
  });

  it('never blocks AT/autofill users with 0 keystrokes, 0 focus, no mouse move, and fast submit', async () => {
    const { enhanceBotProtection } = await import('../../src/lib/bot-protection.js');
    const { form, getScoreField } = makeFakeForm({ honeypotValue: '', emailValue: 'ada@example.com' });

    enhanceBotProtection(form);

    let blocked = false;
    let flagged = null;
    form.addEventListener('vb:botblocked', () => { blocked = true; });
    form.addEventListener('vb:botflagged', (e) => { flagged = e.detail; });

    // Simulate immediate password-manager/autofill submission with zero prior DOM events
    const evt = new FakeEvent('vb:beforesubmit', { bubbles: true, cancelable: true });
    form.dispatchEvent(evt);

    assert.equal(evt.defaultPrevented, false, 'submission must NOT be silently blocked for AT/autofill');
    assert.equal(blocked, false, 'vb:botblocked must not fire without honeypot');
    assert.ok(flagged && flagged.score >= 80 && flagged.reason === 'behavioural', 'advisory vb:botflagged emitted');
    assert.ok(getScoreField()?.value, 'encoded _vb_score hidden field still populated');
  });

  it('hard-blocks when honeypot field is filled', async () => {
    const { enhanceBotProtection } = await import('../../src/lib/bot-protection.js');
    const { form } = makeFakeForm({ honeypotValue: 'http://spam.example', emailValue: 'bot@example.com' });

    enhanceBotProtection(form);

    let blockedDetail = null;
    form.addEventListener('vb:botblocked', (e) => { blockedDetail = e.detail; });

    const evt = new FakeEvent('vb:beforesubmit', { bubbles: true, cancelable: true });
    form.dispatchEvent(evt);

    assert.equal(evt.defaultPrevented, true, 'honeypot fill must prevent submission');
    assert.equal(blockedDetail?.reason, 'honeypot');
    assert.ok(blockedDetail?.score >= 80);
  });

  it('renders an accessible aria-live notice when escalating to Turnstile', async () => {
    const { enhanceBotProtection } = await import('../../src/lib/bot-protection.js');
    const { form, getNoticeField } = makeFakeForm({
      honeypotValue: '',
      emailValue: 'ada@example.com',
      sitekey: 'test-sitekey',
    });

    enhanceBotProtection(form);
    const evt = new FakeEvent('vb:beforesubmit', { bubbles: true, cancelable: true });
    form.dispatchEvent(evt);

    const notice = getNoticeField();
    assert.ok(notice, 'verification notice created');
    assert.equal(notice.getAttribute('role'), 'status');
    assert.equal(notice.getAttribute('aria-live'), 'polite');
    assert.ok(notice.textContent.length > 0);
  });

  it('preserves learned signals passed from a rerendered form', async () => {
    const { enhanceBotProtection } = await import('../../src/lib/bot-protection.js');
    const { form } = makeFakeForm({ honeypotValue: '', emailValue: 'ada@example.com' });

    // Human signals carried over from previous form via vb:rerender
    enhanceBotProtection(form, {
      fieldFocusCount: 3,
      keyboardEventCount: 15,
      mouseMovedInForm: true,
      firstInteractionAt: Date.now() - 5000,
    });

    let flagged = false;
    form.addEventListener('vb:botflagged', () => { flagged = true; });

    const evt = new FakeEvent('vb:beforesubmit', { bubbles: true, cancelable: true });
    form.dispatchEvent(evt);

    assert.equal(evt.defaultPrevented, false);
    assert.equal(flagged, false, 'learned human signals prevent false-positive flagging on rerender');
  });
});

// ── 4. _init-registry multi-handler, onRemove, onAttribute, onFormReset ──

describe('_init-registry multi-handler, onRemove, onAttribute, and onFormReset', () => {
  it('is SSR/Node-safe when document is undefined', async () => {
    const prevDoc = globalThis.document;
    delete globalThis.document;
    try {
      const mod = await import(`../../src/utils/_init-registry.js?ssr=${Date.now()}`);
      assert.doesNotThrow(() => mod.registerInit('[data-test]', () => {}));
      assert.doesNotThrow(() => mod.onFormReset(/** @type {any} */ ({}), () => {}));
    } finally {
      if (prevDoc !== undefined) setGlobal('document', prevDoc);
    }
  });

  it('supports multiple handlers on the same selector, onRemove, onAttribute, and onFormReset', async () => {
    const observers = [];
    const docTarget = new FakeEventTarget();

    class FakeFormElement extends FakeHTMLElement {
      constructor(descendants = []) {
        super();
        this._descendants = descendants;
        this.elements = descendants;
      }
      querySelectorAll() { return this._descendants; }
    }

    const nodeA = new FakeHTMLElement();
    nodeA.nodeType = 1;
    nodeA.matches = (sel) => sel === '[data-shared]';
    nodeA.querySelectorAll = () => [];

    const nodeB = new FakeHTMLElement();
    nodeB.nodeType = 1;
    nodeB.matches = (sel) => sel === '[data-shared]';
    nodeB.querySelectorAll = () => [];

    const formEl = new FakeFormElement([nodeA]);

    setGlobal('Node', { ELEMENT_NODE: 1 });
    setGlobal('HTMLFormElement', FakeFormElement);
    setGlobal('MutationObserver', class {
      constructor(cb) {
        this.cb = cb;
        this.opts = null;
        observers.push(this);
      }
      observe(_root, opts) { this.opts = opts; }
      disconnect() {}
      trigger(records) { this.cb(records); }
    });
    setGlobal('document', {
      readyState: 'complete',
      documentElement: {},
      querySelectorAll: (sel) => sel === '[data-shared]' ? [nodeA] : [],
      addEventListener: (t, fn) => docTarget.addEventListener(t, fn),
      removeEventListener: (t, fn) => docTarget.removeEventListener(t, fn),
      dispatchEvent: (e) => docTarget.dispatchEvent(e),
    });

    const { registerInit, onFormReset } = await import(
      `../../src/utils/_init-registry.js?live=${Date.now()}-${Math.random()}`
    );

    const calls = [];
    const removed = [];
    const attrCalls = [];

    // Register TWO handlers on the exact same selector — neither should overwrite the other
    registerInit('[data-shared]', (el) => calls.push(['h1', el]), {
      onRemove: (el) => removed.push(['r1', el]),
      attributes: ['data-shared'],
      onAttribute: (el, attr) => attrCalls.push([el, attr]),
    });
    registerInit('[data-shared]', (el) => calls.push(['h2', el]));

    assert.deepEqual(calls, [['h1', nodeA], ['h2', nodeA]], 'both handlers ran on existing DOM');

    // Child observer notifies both added handlers and onRemove
    const childObs = observers.find((o) => o.opts?.childList);
    assert.ok(childObs, 'childList observer created');
    childObs.trigger([{ addedNodes: [nodeB], removedNodes: [] }]);
    assert.deepEqual(
      calls.slice(2),
      [['h1', nodeB], ['h2', nodeB]],
      'both handlers ran for dynamically added node',
    );

    childObs.trigger([{ addedNodes: [], removedNodes: [nodeB] }]);
    assert.deepEqual(removed, [['r1', nodeB]], 'onRemove invoked for removed node');

    // Attribute observer notifies onAttribute
    const attrObs = observers.find((o) => o.opts?.attributes);
    assert.ok(attrObs, 'attribute observer created');
    attrObs.trigger([{ type: 'attributes', attributeName: 'data-shared', target: nodeA }]);
    assert.deepEqual(attrCalls, [[nodeA, 'data-shared']], 'onAttribute invoked for watched attribute');

    // onFormReset runs after reset task, and skips cancelled reset
    let resetCount = 0;
    onFormReset(nodeA, () => { resetCount++; });

    const cancelledReset = new FakeEvent('reset', { cancelable: true, target: formEl });
    cancelledReset.preventDefault();
    docTarget.dispatchEvent(cancelledReset);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(resetCount, 0, 'cancelled form reset does not invoke handler');

    const okReset = new FakeEvent('reset', { cancelable: true, target: formEl });
    docTarget.dispatchEvent(okReset);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(resetCount, 1, 'non-cancelled form reset invokes registered handler');
  });
});
