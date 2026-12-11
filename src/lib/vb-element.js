/**
 * VBElement — Minimal base class for Vanilla Breeze web components
 *
 * Provides:
 * - data-upgraded guard (dedupes back-to-back connectedCallbacks with no
 *   disconnect between them — NOT a reconnect guard, see the lifecycle note)
 * - listen() method with automatic cleanup on disconnect
 * - raf() / cancelRaf() methods with automatic cancellation and connection guard
 * - setup()/teardown() lifecycle hooks
 * - properties set before the class was defined are handed to its setters
 *   after the first setup() (a script that runs before the bundle may
 *   already have written `el.value = …`)
 *
 * Lifecycle on move / reconnect: disconnectedCallback runs teardown() and
 * REMOVES data-upgraded, so the next connectedCallback runs setup() again.
 * That means setup() must be idempotent across a disconnect+reconnect: the
 * data-upgraded flag only suppresses a *repeated* connect while the element is
 * still connected, it does not survive a disconnect. A setup() that builds DOM
 * without either a teardown() that removes it or an "already built" guard will
 * duplicate that DOM every time the element is moved. The house patterns are
 * star-rating's `if (this.querySelector(...)) return` and the
 * `node?.parentNode === this` early return.
 *
 * Does NOT provide: props reflection, template rendering, reactivity.
 * Components that need observedAttributes/attributeChangedCallback
 * declare them normally alongside setup()/teardown().
 */
/**
 * The accessor a class defines for a property name, looking from the
 * element's own class up to (not into) HTMLElement. null when the class has
 * no such property, or has a method or a plain value by that name.
 * @param {object | null} proto
 * @param {string} name
 * @returns {PropertyDescriptor | null}
 */
function classAccessor(proto, name) {
  for (let p = proto; p && p !== HTMLElement.prototype; p = Object.getPrototypeOf(p)) {
    const descriptor = Object.getOwnPropertyDescriptor(p, name);
    if (descriptor) return descriptor.get || descriptor.set ? descriptor : null;
  }
  return null;
}

class VBElement extends HTMLElement {
  #cleanups = [];
  /** @type {Set<number>} */
  #rafIds = new Set();
  /** @type {ElementInternals | undefined} */
  #internals;
  /**
   * Properties a script set before this element's class was defined, to be
   * given to the class's setters once the element is set up.
   * @type {Map<string, unknown> | null}
   */
  #early = null;

  constructor() {
    super();
    // A fresh instance has never run setup(), so a data-upgraded it already
    // carries is stale: cloneNode()/importNode() copy it from an upgraded
    // original (the clone is upgraded with the copied attributes in place),
    // and saved/serialised markup can carry it too. Left in place it would
    // make connectedCallback skip setup() and leave the copy inert, and let
    // attributeChangedCallback guards treat an unwired element as live.
    if (this.hasAttribute('data-upgraded')) this.removeAttribute('data-upgraded');
    this.#takeEarlyProperties();
  }

  /**
   * `el.value = x` on an element whose class is not defined yet puts a
   * plain property on the element. When the class arrives, that property
   * sits in front of the class's accessor: the setter never ran, and the
   * getter can no longer be reached, so the element shows one thing and
   * reports another. Take such properties off, and remember the ones that
   * have a setter.
   */
  #takeEarlyProperties() {
    const names = Object.keys(this);
    if (names.length === 0) return;
    const self = /** @type {any} */ (this);
    const proto = Object.getPrototypeOf(this);
    for (const name of names) {
      const accessor = classAccessor(proto, name);
      if (!accessor) continue;
      const value = self[name];
      delete self[name];
      if (accessor.set) (this.#early ??= new Map()).set(name, value);
    }
  }

  /** Give the properties set before definition to their setters. */
  #applyEarlyProperties() {
    const early = this.#early;
    if (!early) return;
    this.#early = null;
    const self = /** @type {any} */ (this);
    for (const [name, value] of early) {
      try {
        self[name] = value;
      } catch (error) {
        console.warn(`[${this.localName}] "${name}" was set before the element was defined and could not be applied.`, error);
      }
    }
  }

  connectedCallback() {
    // Suppresses a repeated connect while still connected. It does NOT survive
    // disconnect (see disconnectedCallback), so setup() still re-runs on every
    // reconnect — see the class-level lifecycle note.
    if (this.hasAttribute('data-upgraded')) return;
    if (this.setup() === false) {
      this._clearListeners();
      return;
    }
    this.setAttribute('data-upgraded', '');
    this.#applyEarlyProperties();
    // Dispatch :upgraded in a microtask so any sibling component definitions
    // queued in the same synchronous script (e.g. a pack's registerComponent
    // calls) complete before consumers react. Without this, listeners that
    // immediately assign .items can hit a race where downstream components
    // (work-item, etc.) aren't defined yet and the default renderer falls
    // back to a plain element.
    queueMicrotask(() => {
      if (this.isConnected) {
        this.dispatchEvent(new CustomEvent(`${this.localName}:upgraded`, { bubbles: true }));
      }
    });
  }

  disconnectedCallback() {
    this._clearListeners();
    this.removeAttribute('data-upgraded');
    this.teardown();
  }

  /**
   * Remove all event listeners registered via `this.listen()` and cancel
   * any pending animation frames scheduled via `this.raf()`.
   * @protected
   */
  _clearListeners() {
    for (const fn of this.#cleanups) fn();
    this.#cleanups = [];
    if (this.#rafIds.size > 0) {
      for (const id of this.#rafIds) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
      }
      this.#rafIds.clear();
    }
  }

  /**
   * Track an event listener for automatic cleanup on disconnect.
   * @param {EventTarget} target
   * @param {string} event
   * @param {EventListenerOrEventListenerObject} handler
   * @param {AddEventListenerOptions} [opts]
   */
  listen(target, event, handler, opts) {
    target.addEventListener(event, handler, opts);
    this.#cleanups.push(() => target.removeEventListener(event, handler, opts));
  }

  /**
   * Schedule a `requestAnimationFrame` callback tied to this element's
   * connected lifecycle. Pending frames are automatically cancelled on
   * disconnect or `_reinit()`, and callbacks are skipped if the element
   * is no longer connected when the frame fires.
   *
   * @param {FrameRequestCallback} callback
   * @returns {number} The animation frame ID.
   */
  raf(callback) {
    let id = 0;
    let settled = false;
    id = requestAnimationFrame((time) => {
      settled = true;
      this.#rafIds.delete(id);
      if (!this.isConnected) return;
      callback(time);
    });
    if (!settled) this.#rafIds.add(id);
    return id;
  }

  /**
   * Cancel a pending frame scheduled via `this.raf()`.
   * @param {number | null | undefined} id
   */
  cancelRaf(id) {
    if (id != null && this.#rafIds.delete(id) && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(id);
    }
  }

  /**
   * Re-run the lifecycle in place: release listeners and pending frames,
   * teardown(), then setup() again and restore data-upgraded. For data
   * setters that rebuild children (e.g. accordion-wc's `panels`). Before
   * the element is connected it only resets; connectedCallback will run
   * setup() normally.
   */
  _reinit() {
    this._clearListeners();
    this.teardown();
    this.removeAttribute('data-upgraded');
    if (!this.isConnected) return;
    if (this.setup() === false) {
      this._clearListeners();
      return;
    }
    this.setAttribute('data-upgraded', '');
    this.#applyEarlyProperties();
  }

  /**
   * Override in subclass. Return false to abort upgrade.
   * @returns {boolean | void}
   */
  setup() {}

  /** Override in subclass for cleanup beyond event listeners. */
  teardown() {}

  /**
   * Toggle a CustomStateSet entry targetable via the `:state(name)` CSS selector.
   * Use for component-private flags. For author-facing state, keep using
   * data-* / aria-* attributes — see admin/specs/custom-state-set-research.md.
   *
   * Lazily attaches ElementInternals on first call; subclasses that already
   * attached internals (form-associated components) must hand them over via
   * `_adoptInternals(this.attachInternals())` in their constructor to avoid
   * the double-attach throw.
   *
   * @param {string} name
   * @param {boolean} on
   */
  setState(name, on) {
    if (!this.#internals) {
      if (typeof this.attachInternals !== 'function') return;
      try {
        this.#internals = this.attachInternals();
      } catch {
        return;
      }
    }
    const states = this.#internals?.states;
    if (!states) return;
    try {
      if (on) states.add(name); else states.delete(name);
    } catch {
      // Legacy --name syntax for older Chromium/WebKit releases
      try {
        const legacy = `--${name}`;
        if (on) states.add(legacy); else states.delete(legacy);
      } catch {
        // CustomStateSet unsupported — silently ignore
      }
    }
  }

  /**
   * Hand pre-attached ElementInternals to the base class. Form-associated
   * subclasses call this in their constructor right after attachInternals().
   * @param {ElementInternals} internals
   */
  _adoptInternals(internals) {
    if (!this.#internals) this.#internals = internals;
  }

  /*
   * Public constraint-validation surface for form-associated subclasses
   * (static formAssociated = true), mirroring native controls so
   * <form-field> and author code can read validity the same way for every
   * VB form control. Non-form-associated elements return undefined / true.
   * Subclasses that need custom behaviour override these.
   */

  /** @returns {ElementInternals | null} */
  #formInternals() {
    const ctor = /** @type {any} */ (this.constructor);
    return ctor.formAssociated && this.#internals ? this.#internals : null;
  }

  /** @returns {ValidityState | undefined} */
  get validity() { return this.#formInternals()?.validity; }

  /** @returns {string} */
  get validationMessage() { return this.#formInternals()?.validationMessage ?? ''; }

  /** @returns {boolean} */
  get willValidate() { return this.#formInternals()?.willValidate ?? false; }

  /** @returns {HTMLFormElement | null} */
  get form() { return this.#formInternals()?.form ?? null; }

  /** @returns {boolean} */
  checkValidity() { return this.#formInternals()?.checkValidity() ?? true; }

  /** @returns {boolean} */
  reportValidity() { return this.#formInternals()?.reportValidity() ?? true; }
}

export { VBElement };
