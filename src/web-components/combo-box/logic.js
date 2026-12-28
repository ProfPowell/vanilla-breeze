import { registerComponent } from '../../lib/bundle-registry.js';

/**
 * combo-box: Form-associated autocomplete combobox
 *
 * Light DOM combobox following the W3C ARIA combobox pattern.
 * Participates in native form submission via ElementInternals. Supports
 * single-select (default) and multi-select (`multiple`) modes.
 *
 * Composes <pop-over data-mode="manual"> for the listbox surface. pop-over
 * owns the popover attribute, anchor-name wiring to the input (single) or
 * the tags-input-area (multi), and the display:none cascade re-assertion
 * (popover_display_gotcha). combo-box keeps ARIA, filtering, keyboard
 * navigation, ElementInternals form integration, and tag management.
 *
 * @attr {string} name - Form field name. A `name` on the inner input (the
 *   no-JS submission path) moves to the host on upgrade so exactly one
 *   value submits.
 * @attr {boolean} required - Makes selection required
 * @attr {boolean} disabled - Disables the input and closes the listbox
 *   (also follows a disabled <fieldset> via formDisabledCallback)
 * @attr {string} filter - Filter mode: "startsWith" | "contains" (default: "contains")
 * @attr {string} value - Get/set selected value programmatically (single mode)
 * @attr {string} placeholder - Input placeholder text
 * @attr {boolean} multiple - Enable multi-select tag mode
 * @attr {number} max - Maximum number of tags (multi mode)
 * @attr {boolean} custom - Allow typed entries (multi mode)
 */

import { VBElement } from '../../lib/vb-element.js';
import { adoptFieldName } from '../../lib/adopt-field-name.js';
// Ensure <pop-over> is registered — combo-box composes it for its listbox surface.
import '../pop-over/logic.js';

let comboBoxSeq = 0;

class ComboBox extends VBElement {
  static formAssociated = true;

  #internals;
  /** @type {HTMLInputElement} */ #input;
  /** @type {HTMLElement} */ #listbox;
  /** @type {HTMLElement} */ #popover;
  /** @type {HTMLElement[]} */ #options = [];
  /** @type {HTMLElement[]} */ #filteredOptions = [];
  #activeIndex = -1;
  #isOpen = false;

  // Single mode state
  #selectedValue = '';
  #selectedLabel = '';
  /** Form-reset target, captured on first setup only (the value attribute
   *  reflects the live selection, so re-reading it on reconnect drifts). */
  /** @type {string | undefined} */ #initialValue;
  #disabled = false;

  // Multi mode state
  /** @type {HTMLElement} */ #inputArea;
  /** @type {HTMLElement} */ #liveRegion;
  #selectedTags = []; // { value, label }

  constructor() {
    super();
    this.#internals = this.attachInternals();
    this._adoptInternals(this.#internals);
  }

  get #isMultiple() {
    return this.hasAttribute('multiple');
  }

  setup() {
    const input = /** @type {HTMLInputElement | null} */ (
      this.querySelector(':scope > input') ||
      this.querySelector(':scope > .tags-input-area > input')
    );
    if (!input) return false;
    this.#input = input;

    // PE submission path: without JS the inner input submits its own name
    // (the typed text). Upgraded, the host submits the option value via
    // ElementInternals, so move the name to the host (host wins if both are
    // set) and strip it from the input — exactly one value is submitted.
    // What says how the named field is sent (data-value-type, data-header)
    // goes with the name.
    adoptFieldName(this, this.#input);

    // Find listbox (may already be wrapped in pop-over from a prior upgrade)
    const listbox = /** @type {HTMLElement | null} */ (this.querySelector('ul, ol'));
    if (!listbox) return false;
    this.#listbox = listbox;

    // Multi mode: ensure .tags-input-area wrapper exists and input is inside.
    if (this.#isMultiple) {
      let inputArea = /** @type {HTMLElement | null} */ (this.querySelector(':scope > .tags-input-area'));
      if (!inputArea) {
        inputArea = document.createElement('div');
        inputArea.className = 'tags-input-area';
        // Insert before the listbox or its pop-over wrapper.
        const beforeNode = this.querySelector(':scope > pop-over[data-combobox-host]') || this.#listbox;
        this.insertBefore(inputArea, beforeNode);
      }
      this.#inputArea = inputArea;
      if (this.#input.parentNode !== this.#inputArea) {
        this.#inputArea.appendChild(this.#input);
      }

      let liveRegion = /** @type {HTMLElement | null} */ (this.querySelector(':scope > [data-combobox-live]'));
      if (!liveRegion) {
        liveRegion = document.createElement('div');
        liveRegion.setAttribute('aria-live', 'polite');
        liveRegion.setAttribute('aria-atomic', 'true');
        liveRegion.setAttribute('data-combobox-live', '');
        liveRegion.className = 'visually-hidden';
        this.appendChild(liveRegion);
      }
      this.#liveRegion = liveRegion;
    }

    const placeholder = this.getAttribute('placeholder');
    if (placeholder && !this.#input.getAttribute('placeholder')) {
      this.#input.setAttribute('placeholder', placeholder);
    }

    const uid = `cb${++comboBoxSeq}`;
    if (!this.#listbox.id) this.#listbox.id = `combobox-listbox-${uid}`;

    // ARIA
    // W3C combobox pattern (ARIA 1.2): role and states on the same focusable
    // input. The role used to go through ElementInternals, which put it on
    // the host in Chromium (states on the input) and on the input in Firefox,
    // so the two browsers exposed different trees (vanilla-breeze-tnmf).
    this.#input.setAttribute('role', 'combobox');
    this.#input.setAttribute('aria-expanded', 'false');
    this.#input.setAttribute('aria-autocomplete', 'list');
    this.#input.setAttribute('aria-controls', this.#listbox.id);
    this.#input.setAttribute('autocomplete', 'off');

    this.#listbox.setAttribute('role', 'listbox');
    if (this.#isMultiple) this.#listbox.setAttribute('aria-multiselectable', 'true');

    // Compose pop-over: ensure the listbox lives inside a manual-mode
    // pop-over anchored to the visible input/tags area. Configure pop-over
    // attributes BEFORE connecting it so its setup() reads them.
    const anchorEl = this.#isMultiple ? this.#inputArea : this.#input;
    if (!anchorEl.id) anchorEl.id = `combobox-anchor-${uid}`;

    const existing = /** @type {HTMLElement | null} */ (
      this.querySelector(':scope > pop-over[data-combobox-host]'));
    if (existing) {
      this.#popover = existing;
    } else {
      this.#popover = document.createElement('pop-over');
      this.#popover.setAttribute('data-combobox-host', '');
      this.#popover.id = `combobox-pop-${uid}`;
      this.#popover.dataset.mode = 'manual';
      this.#popover.dataset.position = 'bottom-start';
      this.#popover.dataset.anchor = anchorEl.id;
      this.#popover.appendChild(this.#listbox);
      this.appendChild(this.#popover);
    }
    // Idempotent reconfiguration on re-setup.
    this.#popover.dataset.anchor = anchorEl.id;
    if (this.#listbox.parentElement !== this.#popover) {
      this.#popover.appendChild(this.#listbox);
    }

    this.#collectOptions();

    if (!this.#isMultiple) {
      const initialValue = this.getAttribute('value');
      if (initialValue) this.#selectByValue(initialValue, false);
      if (this.#initialValue === undefined) this.#initialValue = this.#selectedValue;
    }

    this.listen(this.#input, 'input', this.#handleInput);
    this.listen(this.#input, 'keydown', this.#handleKeyDown);
    this.listen(this.#input, 'focus', this.#handleFocus);
    this.listen(this.#input, 'click', this.#handleInputClick);
    this.listen(this.#listbox, 'click', this.#handleOptionClick);
    this.listen(this.#listbox, 'pointerdown', this.#handleOptionPointerDown);
    this.listen(document, 'click', this.#handleOutsideClick);

    // Sync close state if pop-over hides (e.g. external .hide() call).
    this.listen(this.#popover, 'pop-over:hide', this.#handlePopoverHide);
    // Mirror validity onto the focusable input once the browser reports it
    // invalid (submit / checkValidity) — not on load, which would announce
    // "invalid" before the user has touched the field.
    this.listen(this, 'invalid', this.#handleInvalid);

    this.#syncFormValue();
    this.#validate();
    this.#close();
    this.#applyDisabled(this.matches(':disabled'));
    return true;
  }

  teardown() {}

  #handleInvalid = () => {
    this.#input.setAttribute('aria-invalid', 'true');
  };

  formDisabledCallback(disabled) {
    if (this.#input) this.#applyDisabled(disabled);
  }

  #applyDisabled(disabled) {
    this.#disabled = disabled;
    if (disabled) this.#close();
    const max = this.#getMax();
    const atMax = this.#isMultiple && max > 0 && this.#selectedTags.length >= max;
    this.#input.disabled = disabled || atMax;
    if (this.#inputArea) {
      for (const btn of this.#inputArea.querySelectorAll('.tag button')) {
        /** @type {HTMLButtonElement} */ (btn).disabled = disabled;
      }
    }
  }

  #collectOptions() {
    this.#options = /** @type {HTMLElement[]} */ (Array.from(this.#listbox.querySelectorAll(':scope > li[data-value]')));
    const selectedSet = this.#isMultiple
      ? new Set(this.#selectedTags.map(t => t.value))
      : null;
    this.#options.forEach((option, index) => {
      option.setAttribute('role', 'option');
      const val = option.dataset.value ?? '';
      const isSelected = selectedSet
        ? selectedSet.has(val)
        : (this.#selectedValue !== '' && val === this.#selectedValue);
      option.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (!option.id) option.id = `${this.#listbox.id}-option-${index}`;
    });
    this.#filteredOptions = [...this.#options];
  }

  // --- Multi mode: Tag management ---

  /**
   * @param {string} value
   * @param {string} label
   * @param {{ silent?: boolean }} [options] - silent: no announcement and no
   *   combo-box:change (a restore is not the user's doing)
   */
  #addTag(value, label, { silent = false } = {}) {
    if (this.#selectedTags.some(t => t.value === value)) return;

    const max = this.#getMax();
    if (max && this.#selectedTags.length >= max) return;

    this.#selectedTags.push({ value, label });

    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.dataset.value = value;
    tag.textContent = label + ' ';

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.setAttribute('aria-label', `Remove ${label}`);
    removeBtn.innerHTML = '&times;';
    removeBtn.disabled = this.#disabled;
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.#removeTag(value);
    });
    tag.appendChild(removeBtn);

    this.#inputArea.insertBefore(tag, this.#input);

    const option = this.#options.find(o => o.getAttribute('data-value') === value);
    if (option) option.setAttribute('aria-selected', 'true');

    if (!silent) this.#announce(`${label} added`);

    this.#input.value = '';
    this.#filterOptions('');
    this.#syncFormValue();
    this.#validate();
    if (!silent) this.#fireChange();

    if (max && this.#selectedTags.length >= max) {
      this.#input.disabled = true;
      this.#close();
    }
  }

  #removeTag(value) {
    const index = this.#selectedTags.findIndex(t => t.value === value);
    if (index === -1) return;

    const removed = this.#selectedTags.splice(index, 1)[0];

    const tagEl = this.#inputArea.querySelector(`.tag[data-value="${CSS.escape(value)}"]`);
    if (tagEl) tagEl.remove();

    const option = this.#options.find(o => o.getAttribute('data-value') === value);
    if (option) option.setAttribute('aria-selected', 'false');

    this.#announce(`${removed.label} removed`);

    const max = this.#getMax();
    if (max && this.#input.disabled) this.#input.disabled = this.#disabled;

    this.#filterOptions(this.#input.value.trim());
    this.#syncFormValue();
    this.#validate();
    this.#fireChange();
    this.#input.focus();
  }

  #getMax() {
    const val = this.getAttribute('max');
    return val ? parseInt(val, 10) : 0;
  }

  #announce(message) {
    if (!this.#liveRegion) return;
    this.#liveRegion.textContent = '';
    this.raf(() => { if (this.#liveRegion) this.#liveRegion.textContent = message; });
  }

  // --- Event handlers ---

  #handleInput = () => {
    const query = this.#input.value.trim();

    if (!this.#isMultiple && this.#selectedValue) {
      const prev = this.#listbox.querySelector('[aria-selected="true"]');
      if (prev) prev.setAttribute('aria-selected', 'false');
      this.#selectedValue = '';
      this.#selectedLabel = '';
      this.removeAttribute('value');
      this.#syncFormValue();
      this.#validate();
    }

    this.#filterOptions(query);
    this.#open();
  };

  #handleKeyDown = (e) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!this.#isOpen) this.#open();
        this.#focusOption(this.#activeIndex + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!this.#isOpen) this.#open();
        this.#focusOption(this.#activeIndex - 1);
        break;
      case 'Home':
        if (this.#isOpen) { e.preventDefault(); this.#focusOption(0); }
        break;
      case 'End':
        if (this.#isOpen) { e.preventDefault(); this.#focusOption(this.#filteredOptions.length - 1); }
        break;
      case 'Enter':
        // Only consume Enter when it does something here; otherwise it
        // submits the surrounding form like any text input.
        if (this.#isOpen && this.#activeIndex >= 0 && this.#filteredOptions[this.#activeIndex]) {
          e.preventDefault();
          const option = this.#filteredOptions[this.#activeIndex];
          if (this.#isMultiple) this.#addTag(option.getAttribute('data-value') ?? '', option.textContent.trim());
          else this.#selectOption(option);
        } else if (this.#isMultiple && this.hasAttribute('custom') && this.#input.value.trim()) {
          e.preventDefault();
          const text = this.#input.value.trim();
          this.#addTag(text, text);
        }
        break;
      case 'Backspace':
        if (this.#isMultiple && !this.#input.value && this.#selectedTags.length > 0) {
          const lastTag = this.#selectedTags[this.#selectedTags.length - 1];
          this.#removeTag(lastTag.value);
        }
        break;
      case ',':
        if (this.#isMultiple && this.hasAttribute('custom') && this.#input.value.trim()) {
          e.preventDefault();
          const text = this.#input.value.trim();
          this.#addTag(text, text);
        }
        break;
      case 'Escape':
        if (this.#isOpen) {
          e.preventDefault();
          e.stopPropagation();
          this.#close();
          this.#input.focus();
        }
        break;
      case 'Tab':
        if (this.#isOpen) this.#close();
        break;
    }
  };

  #handleFocus = () => {
    if (this.#isMultiple) {
      this.#filterOptions(this.#input.value.trim());
      this.#open();
    } else {
      if (this.#input.value || !this.#selectedValue) {
        this.#filterOptions(this.#input.value.trim());
        this.#open();
      }
    }
  };

  #handleInputClick = () => {
    if (!this.#isOpen) {
      this.#filterOptions(this.#input.value.trim());
      this.#open();
    }
  };

  #handleOptionClick = (e) => {
    const option = e.target.closest('li[data-value]');
    if (option && this.#filteredOptions.includes(option)) {
      if (this.#isMultiple) this.#addTag(option.getAttribute('data-value'), option.textContent.trim());
      else this.#selectOption(option);
    }
  };

  #handleOptionPointerDown = (e) => {
    // Prevent input blur when clicking options
    e.preventDefault();
  };

  #handleOutsideClick = (e) => {
    if (this.#isOpen && !this.contains(e.target)) this.#close();
  };

  // --- Filtering ---

  #filterOptions(query) {
    const mode = this.getAttribute('filter') || 'contains';
    const lowerQuery = query.toLowerCase();
    const selectedValues = this.#isMultiple
      ? new Set(this.#selectedTags.map(t => t.value))
      : null;

    this.#filteredOptions = [];

    this.#options.forEach(option => {
      const value = option.getAttribute('data-value');
      const text = option.textContent.trim().toLowerCase();

      if (selectedValues && selectedValues.has(value)) {
        option.hidden = true;
        return;
      }

      let matches;
      if (!query) matches = true;
      else if (mode === 'startsWith') matches = text.startsWith(lowerQuery);
      else matches = text.includes(lowerQuery);

      option.hidden = !matches;
      if (matches) this.#filteredOptions.push(option);
    });

    this.#activeIndex = -1;
    this.#clearActiveDescendant();
    this.setState('no-matches', this.#filteredOptions.length === 0);
  }

  // --- Option navigation ---

  #focusOption(index) {
    if (this.#filteredOptions.length === 0) return;
    if (index < 0) index = this.#filteredOptions.length - 1;
    if (index >= this.#filteredOptions.length) index = 0;

    if (this.#activeIndex >= 0 && this.#filteredOptions[this.#activeIndex]) {
      this.#filteredOptions[this.#activeIndex].removeAttribute('data-active');
    }

    this.#activeIndex = index;
    const option = this.#filteredOptions[index];
    option.setAttribute('data-active', '');
    option.scrollIntoView({ block: 'nearest' });
    this.#input.setAttribute('aria-activedescendant', option.id);
  }

  #clearActiveDescendant() {
    this.#options.forEach(opt => opt.removeAttribute('data-active'));
    this.#input.removeAttribute('aria-activedescendant');
  }

  // --- Selection (single mode) ---

  /**
   * @param {Element} option
   * @param {string} [source='internal'] - Origin of the change, reported in the change event.
   */
  #selectOption(option, source = 'internal') {
    const value = option.getAttribute('data-value') || '';
    const label = option.textContent.trim();
    if (this.#selectedValue === value) {
      // Re-choosing the current option: nothing changes, but the user's
      // pick must still close the list and restore the input text.
      this.#input.value = label;
      this.#close();
      this.#input.focus();
      return;
    }

    this.#options.forEach(opt => opt.setAttribute('aria-selected', 'false'));
    option.setAttribute('aria-selected', 'true');
    this.#selectedValue = value;
    this.#selectedLabel = label;
    this.#input.value = label;
    this.setAttribute('value', value);

    this.#syncFormValue();
    this.#validate();
    this.#close();
    this.#input.focus();

    this.dispatchEvent(new CustomEvent('combo-box:change', {
      bubbles: true,
      detail: { value, label, source }
    }));
  }

  #selectByValue(value, fireEvent = true, source = 'api') {
    const option = this.#options.find(opt => opt.getAttribute('data-value') === value);
    if (option) {
      if (fireEvent) {
        this.#selectOption(option, source);
      } else {
        this.#options.forEach(opt => opt.setAttribute('aria-selected', 'false'));
        option.setAttribute('aria-selected', 'true');
        this.#selectedValue = value;
        this.#selectedLabel = option.textContent.trim();
        this.#input.value = this.#selectedLabel;
        this.setAttribute('value', value);
      }
    }
  }

  // --- Open / Close ---

  #open() {
    if (this.#isOpen || this.#disabled) return;

    this.#isOpen = true;
    this.setAttribute('open', '');
    this.#input.setAttribute('aria-expanded', 'true');

    /** @type {any} */ (this.#popover)?.show();

    this.dispatchEvent(new CustomEvent('combo-box:open', { bubbles: true }));
  }

  #close() {
    if (!this.#isOpen) return;

    this.#isOpen = false;
    this.removeAttribute('open');
    this.#input.setAttribute('aria-expanded', 'false');
    this.#activeIndex = -1;
    this.#clearActiveDescendant();

    /** @type {any} */ (this.#popover)?.hide();

    this.dispatchEvent(new CustomEvent('combo-box:close', { bubbles: true }));
  }

  #handlePopoverHide = () => {
    // Sync state if pop-over closed for any other reason (defensive).
    if (!this.#isOpen) return;
    this.#isOpen = false;
    this.removeAttribute('open');
    this.#input.setAttribute('aria-expanded', 'false');
    this.#activeIndex = -1;
    this.#clearActiveDescendant();
    this.dispatchEvent(new CustomEvent('combo-box:close', { bubbles: true }));
  };

  // --- Form integration ---

  #syncFormValue() {
    if (this.#isMultiple) {
      // One entry per tag, under the element's name. With no name it
      // submits nothing, as a control with no name does: entries handed
      // over as FormData are submitted whatever the element is called.
      const name = this.getAttribute('name');
      if (name && this.#selectedTags.length > 0) {
        const formData = new FormData();
        for (const tag of this.#selectedTags) formData.append(name, tag.value);
        this.#internals.setFormValue(formData);
      } else {
        this.#internals.setFormValue(null);
      }
    } else {
      // Single mode always submits one entry, an empty value when nothing
      // is selected, as the plain <input> it enhances submits.
      // The saved state is the value too (the default), so a restore finds
      // its option again. Saving the label here restored nothing.
      this.#internals.setFormValue(this.#selectedValue || '');
    }
  }

  #validate() {
    if (this.hasAttribute('required')) {
      if (this.#isMultiple) {
        if (this.#selectedTags.length === 0) {
          this.#internals.setValidity({ valueMissing: true }, 'Please select at least one option', this.#input);
        } else {
          this.#internals.setValidity({});
        }
      } else {
        if (!this.#selectedValue) {
          this.#internals.setValidity({ valueMissing: true }, 'Please select an option', this.#input);
        } else {
          this.#internals.setValidity({});
        }
      }
    } else {
      this.#internals.setValidity({});
    }
    if (this.#internals.validity.valid) this.#input.removeAttribute('aria-invalid');
  }

  #fireChange() {
    this.dispatchEvent(new CustomEvent('combo-box:change', {
      bubbles: true,
      detail: {
        values: this.#selectedTags.map(t => t.value),
        labels: this.#selectedTags.map(t => t.label),
        source: 'internal',
      }
    }));
  }

  formResetCallback() {
    if (this.#isMultiple) {
      this.#inputArea.querySelectorAll('.tag').forEach(t => t.remove());
      this.#selectedTags = [];
      this.#input.value = '';
      this.#input.disabled = this.#disabled;
    } else {
      this.#selectedValue = '';
      this.#selectedLabel = '';
      this.#input.value = '';
      this.removeAttribute('value');
    }

    this.#options.forEach(opt => {
      opt.setAttribute('aria-selected', 'false');
      opt.hidden = false;
    });
    this.#filteredOptions = [...this.#options];
    this.#activeIndex = -1;
    this.#clearActiveDescendant();
    this.#close();

    this.#input.removeAttribute('aria-invalid');
    if (!this.#isMultiple && this.#initialValue) {
      this.#selectByValue(this.#initialValue, false);
    }

    this.#syncFormValue();
    this.#validate();
  }

  /**
   * The browser hands back what setFormValue saved: the value in single
   * mode, the submitted FormData (one entry per tag) in multiple mode.
   * @param {string | File | FormData | null} state
   */
  formStateRestoreCallback(state) {
    if (this.#isMultiple) {
      if (!(state instanceof FormData)) return;
      const typed = this.hasAttribute('custom');
      for (const [, value] of state) {
        if (typeof value !== 'string') continue;
        const option = this.#options.find(o => o.getAttribute('data-value') === value);
        // A value with no option is a typed entry: kept only where typed
        // entries are allowed. Its value is its label.
        if (!option && !typed) continue;
        this.#addTag(value, option ? (option.textContent ?? '').trim() : value, { silent: true });
      }
      return;
    }
    if (typeof state !== 'string') return;
    // An empty value counts: the user had cleared the selection.
    if (state === '') {
      this.#clearSelection();
      return;
    }
    this.#selectByValue(state, false);
    this.#syncFormValue();
    this.#validate();
  }

  // --- Public API ---

  get value() { return this.#selectedValue; }

  set value(val) {
    if (val) this.#selectByValue(val);
    else this.#clearSelection();
  }

  #clearSelection() {
    this.#options.forEach(opt => opt.setAttribute('aria-selected', 'false'));
    this.#selectedValue = '';
    this.#selectedLabel = '';
    if (this.#input) this.#input.value = '';
    this.removeAttribute('value');
    this.#syncFormValue();
    this.#validate();
  }

  get label() { return this.#selectedLabel; }
  get values() { return this.#selectedTags.map(t => t.value); }
  get labels() { return this.#selectedTags.map(t => t.label); }

  static get observedAttributes() {
    return ['value', 'disabled'];
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (!this.#input) return;
    if (name === 'disabled') {
      this.#applyDisabled(this.matches(':disabled'));
      return;
    }
    // removeAttribute('value') arrives as null — treat it like value="".
    const next = newValue ?? '';
    if (name === 'value' && next !== this.#selectedValue) {
      if (next) {
        this.#selectByValue(next, false);
        this.#syncFormValue();
        this.#validate();
      } else {
        this.#clearSelection();
      }
    }
  }
}

registerComponent('combo-box', ComboBox);

export { ComboBox };
