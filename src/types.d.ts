/**
 * Public TypeScript declarations and global augmentations for Vanilla Breeze.
 *
 * - Exports the public runtime API matching `src/main.js` (`ThemeManager`,
 *   `Analytics`, `VB`, `VBStore`, `VBService`, `VBServiceError`, `VbI18n`,
 *   `getLocale`, `usableLocale`, `isRTL`, `formatList`, `formatDisplayName`,
 *   `formatDuration`, `formatDateRange`, `announce`, `diffLines`,
 *   `renderDiffFragment`, `registerComponent`, `registerEffect`,
 *   `activateBundle`), plus TypeScript interfaces/types (`VBElement`,
 *   `VBRecordFieldSchema`, `VBRecordMixin`, `VBCollectionDiff`,
 *   `VBCollectionMixin`, `TextDiffOp`, `RequestPlan`, `VBFormRequest`,
 *   `VBThemeMode`, `VBEffectiveMode`, `VBThemePickerElement`, etc.).
 * - Augments global `Window`, `CSSStyleDeclaration`, `Navigator`, `Element`,
 *   and `HTMLElementTagNameMap` for all Vanilla Breeze custom elements.
 */

// ---------------------------------------------------------------------------
// Public runtime & library types
// ---------------------------------------------------------------------------

/** Minimal base interface for Vanilla Breeze web components (import class from `vanilla-breeze/lib/vb-element.js`). */
export interface VBElement extends HTMLElement {
  connectedCallback(): void;
  disconnectedCallback(): void;
  /** Track an event listener for automatic cleanup on disconnect. */
  listen(
    target: EventTarget,
    event: string,
    handler: EventListenerOrEventListenerObject,
    opts?: AddEventListenerOptions | boolean,
  ): void;
  /** Schedule a requestAnimationFrame callback tied to this element's connected lifecycle. */
  raf(callback: FrameRequestCallback): number;
  /** Cancel a pending frame scheduled via raf(). */
  cancelRaf(id: number | null | undefined): void;
  /** Override in subclass. Return false to abort upgrade. */
  setup(): boolean | void;
  /** Override in subclass for cleanup beyond event listeners. */
  teardown(): void;
  /** Drain tracked listeners, run teardown(), and re-run setup() in place. */
  _reinit(): void;
  /** Toggle a CustomStateSet entry targetable via `:state(name)`. */
  setState(name: string, on: boolean): void;
  /** Hand pre-attached ElementInternals to the base class (form-associated elements). */
  _adoptInternals(internals: ElementInternals): void;
  /** Constraint validation state for form-associated subclasses. */
  readonly validity: ValidityState | undefined;
  /** Validation message for form-associated subclasses. */
  readonly validationMessage: string;
  /** Whether a form-associated subclass participates in validation. */
  readonly willValidate: boolean;
  /** Associated form owner for form-associated subclasses. */
  readonly form: HTMLFormElement | null;
  /** Check constraint validity for form-associated subclasses. */
  checkValidity(): boolean;
  /** Report constraint validity for form-associated subclasses. */
  reportValidity(): boolean;
}

/** `<theme-picker>` element interface with `scope` and popover controls. */
export interface VBThemePickerElement extends VBElement {
  /** `'site'` (default) persists choices; `'page'` applies to this page only. */
  scope?: 'site' | 'page' | string;
  readonly isOpen: boolean;
  open(): void;
  close(): void;
  toggle(): void;
}

/** Field descriptor for a `VBRecord` `static dataSchema` entry. */
export interface VBRecordFieldSchema {
  attr: string;
  type?: 'string' | 'number' | 'boolean';
  reflect?: 'always' | 'whenSet' | 'never';
}

/** Mixin instance shape added by `VBRecord(Base)` (import from `vanilla-breeze/lib/vb-record.js`). */
export interface VBRecordMixin {
  data: Record<string, unknown>;
  attributeChangedCallback?(name: string, oldVal: string | null, newVal: string | null): void;
}

/** Result of a keyed collection diff passed to `_postRender()`. */
export interface VBCollectionDiff<TItem = any> {
  added: Element[];
  moved: Element[];
  removed: Element[];
  items: TItem[];
}

/** Mixin instance shape added by `VBCollection(Base)` (import from `vanilla-breeze/lib/vb-collection.js`). */
export interface VBCollectionMixin<TItem = any> {
  items: TItem[];
  _renderItem(item: TItem): Element;
  _containerFor(item: TItem, existingEl: Element | null): Element;
  _postRender(diff: VBCollectionDiff<TItem>): void;
  _emit(name: string, detail: Record<string, unknown>, source?: string): void;
  _nodeFor(key: unknown): Element | null;
  _seedCollection(items: TItem[], nodeMap: Map<unknown, Element>): void;
  _setItemsSilently(items: TItem[]): void;
}

/** A single line operation produced by `diffLines()`. */
export interface TextDiffOp {
  type: 'eq' | 'add' | 'del';
  text: string;
}

/** Form submission request plan produced by `vanilla-breeze/form-request`'s `planRequest()`. */
export type RequestPlan = import('./lib/form-request.js').RequestPlan;

/** Full module surface of `vanilla-breeze/form-request`. */
export type VBFormRequest = typeof import('./lib/form-request.js');

/** Analytics configuration accepted by `Analytics.init()` and `window.vbAnalyticsConfig`. */
export type VBAnalyticsConfig = Parameters<typeof import('./lib/analytics.js').Analytics.init>[0];

/** Shape of `window.VB` after runtime modules attach. */
export type VBGlobal = typeof import('./lib/vb.js').VB & {
  store?: typeof import('./lib/vb-store.js').VBStore;
  service?: typeof import('./lib/vb-service.js').VBService;
  ServiceError?: typeof import('./lib/vb-service.js').VBServiceError;
  themeManager?: typeof import('./lib/theme-manager.js').ThemeManager;
};

/** Effect definition passed to `registerEffect()`. */
export interface VBEffectDefinition {
  selector: string;
  init: (el: Element) => void;
  destroy?: (el: Element) => void;
  reducedMotionFallback?: (el: Element) => void;
}

/** Options passed to `registerComponent()`. */
export interface VBRegisterComponentOptions {
  bundle?: string;
  contract?: string;
  priority?: number;
}

/** Register a custom element with priority-based conflict resolution. */
export declare function registerComponent(
  tag: string,
  impl: typeof HTMLElement,
  opts?: VBRegisterComponentOptions,
): void;

/** Register a DOM effect that auto-initializes on matching elements. */
export declare function registerEffect(name: string, def: VBEffectDefinition): void;

/** Activate a full pack by loading its CSS and JS from the CDN path. */
export declare function activateBundle(
  bundleName: string,
  opts?: { basePath?: string },
): Promise<void>;

/** Theme manager singleton. */
export declare const ThemeManager: typeof import('./lib/theme-manager.js').ThemeManager;

/** First-party cookieless analytics runtime. */
export declare const Analytics: typeof import('./lib/analytics.js').Analytics;

/** Unified effects, triggers, and transitions runtime. */
export declare const VB: typeof import('./lib/vb.js').VB;

/** Persistent storage helper. */
export declare const VBStore: typeof import('./lib/vb-store.js').VBStore;

/** Service client helper. */
export declare const VBService: typeof import('./lib/vb-service.js').VBService;

/** Service client error class. */
export declare const VBServiceError: typeof import('./lib/vb-service.js').VBServiceError;

/** Internationalization helper class. */
export declare const VbI18n: typeof import('./lib/i18n.js').VbI18n;

/** Resolve the effective locale for an element or document. */
export declare const getLocale: typeof import('./lib/i18n.js').getLocale;

/** Return a canonical usable locale string. */
export declare const usableLocale: typeof import('./lib/i18n.js').usableLocale;

/** Check whether a locale or element uses right-to-left direction. */
export declare const isRTL: typeof import('./lib/i18n.js').isRTL;

/** Format an iterable of strings as a locale-aware list via Intl.ListFormat. */
export declare const formatList: typeof import('./lib/i18n.js').formatList;

/** Format a language, region, currency, script, calendar, or dateTimeField code via Intl.DisplayNames. */
export declare const formatDisplayName: typeof import('./lib/i18n.js').formatDisplayName;

/** Format an ISO 8601 duration string, duration object, or seconds via Intl.DurationFormat. */
export declare const formatDuration: typeof import('./lib/i18n.js').formatDuration;

/** Format a date/time range via Intl.DateTimeFormat#formatRange(). */
export declare const formatDateRange: typeof import('./lib/i18n.js').formatDateRange;

/** Announce a message through the shared screen-reader live region. */
export declare const announce: typeof import('./lib/announce.js').announce;

/** Compute a line diff of two strings. */
export declare function diffLines(oldText: string, newText: string): TextDiffOp[];

/** Render a line diff as a DocumentFragment containing `<ins>`/`<del>` nodes. */
export declare function renderDiffFragment(ops: TextDiffOp[]): DocumentFragment;

// ---------------------------------------------------------------------------
// Global augmentations & ambient helper interfaces
// ---------------------------------------------------------------------------

declare global {
  interface Window {
    VanillaBreeze?: {
      charts?: typeof import('./lib/charts.js').charts;
      mockImage?: typeof import('./lib/mock-image.js');
      [key: string]: unknown;
    };
    VBLabs?: Record<string, unknown>;
    __VB_COMPONENT_BASE?: string;
    __VB_THEME_BASE?: string;
    __VB_SERVICE_WORKER?: boolean | string;
    __VB_ENV_LOCATION?: { hemisphere?: 'north' | 'south' };
    __vbAuthoredRoot?: Record<string, string | null>;
    vbAnalyticsConfig?: VBAnalyticsConfig;
    VB?: VBGlobal;
    __commandRegistry?: VBCommandRegistry;
    webkitAudioContext?: typeof AudioContext;
    VBMath?: VBMathGlobal;
    clipboardData?: DataTransfer;
  }

  /** Build-time version injected by esbuild */
  const __VB_VERSION__: string;

  // CSS API extensions (emerging specs not yet in lib.dom.d.ts)
  interface CSSStyleDeclaration {
    anchorName: string;
    positionAnchor: string;
    fieldSizing: string;
  }

  // Navigator extensions (non-standard / emerging)
  interface Navigator {
    /** Global Privacy Control signal — Firefox & Brave expose this; Chrome/Safari do not. */
    globalPrivacyControl?: boolean;
  }

  // HTMLElement extensions (popover API ships, but lib.dom.d.ts coverage is patchy)
  interface Element {
    hidePopover?(): void;
    showPopover?(): void;
    togglePopover?(force?: boolean): boolean;
  }

  // Vanilla Breeze custom element tag map
  interface HTMLElementTagNameMap {
    'accordion-wc': VBElement;
    'activity-feed': VBElement;
    'ai-chat': VBElement;
    'ai-summary': VBElement;
    'analytics-panel': VBElement;
    'audio-player': VBElement;
    'audio-visualizer': VBElement;
    'author-index': VBElement;
    'brand-mark': VBElement;
    'bread-crumb': VBElement;
    'calendar-event': HTMLElement;
    'calendar-wc': VBElement;
    'card-list': VBElement;
    'carousel-wc': VBElement;
    'change-set': VBElement;
    'chart-wc': VBElement;
    'chat-bubble': HTMLElement;
    'chat-input': VBElement;
    'chat-message': HTMLElement;
    'chat-thread': HTMLElement;
    'chat-window': VBElement;
    'color-picker': VBElement;
    'combo-box': VBElement;
    'command-group': HTMLElement;
    'command-item': HTMLElement;
    'command-palette': VBElement;
    'comment-box': VBElement;
    'comment-thread': VBElement;
    'comment-wc': VBElement;
    'compare-surface': VBElement;
    'consent-banner': VBElement;
    'content-lens': VBElement;
    'content-swap': VBElement;
    'context-menu': VBElement;
    'data-table': VBElement;
    'date-picker': VBElement;
    'day-view': VBElement;
    'diagram-wc': VBElement;
    'drag-surface': VBElement;
    'drop-down': VBElement;
    'emoji-picker': VBElement;
    'fab-stack': HTMLElement;
    'flow-diagram': VBElement;
    'foot-note': HTMLElement;
    'foot-notes': VBElement;
    'form-field': VBElement;
    'geo-map': VBElement;
    'glossary-index': VBElement;
    'glossary-wc': VBElement;
    'heading-links': VBElement;
    'highlight-wc': VBElement;
    'hour-view': HTMLElement;
    'icon-wc': HTMLElement;
    'image-gallery': VBElement;
    'image-map': VBElement;
    'include-file': VBElement;
    'layout-badge': HTMLElement;
    'layout-canvas': HTMLElement;
    'layout-card': HTMLElement;
    'layout-center': HTMLElement;
    'layout-cluster': HTMLElement;
    'layout-columns': HTMLElement;
    'layout-cover': HTMLElement;
    'layout-grid': HTMLElement;
    'layout-imposter': HTMLElement;
    'layout-reel': HTMLElement;
    'layout-sidebar': HTMLElement;
    'layout-stack': HTMLElement;
    'layout-switcher': HTMLElement;
    'layout-text': HTMLElement;
    'loading-spinner': HTMLElement;
    'map-area': HTMLElement;
    'markdown-editor': VBElement;
    'markdown-viewer': VBElement;
    'mobile-menu': HTMLElement;
    'nav-bar': VBElement;
    'note-wc': VBElement;
    'notification-wc': VBElement;
    'page-info': VBElement;
    'page-stats': VBElement;
    'page-toc': VBElement;
    'page-tools': VBElement;
    'page-tour': VBElement;
    'pager-wc': VBElement;
    'poll-wc': VBElement;
    'pop-over': VBElement;
    'popularity-index': VBElement;
    'print-page': VBElement;
    'progress-tracker': VBElement;
    'qr-code': VBElement;
    'reaction-bar': VBElement;
    'reader-view': VBElement;
    'reading-progress': VBElement;
    'recently-visited': VBElement;
    'score-card': VBElement;
    'selection-menu': VBElement;
    'semantic-card': HTMLElement;
    'settings-panel': VBElement;
    'share-wc': VBElement;
    'short-cuts': VBElement;
    'site-index': VBElement;
    'site-legal': HTMLElement;
    'site-map': VBElement;
    'site-search': VBElement;
    'site-tools': HTMLElement;
    'slide-accept': VBElement;
    'social-embed': VBElement;
    'social-feed': VBElement;
    'social-links': HTMLElement;
    'split-surface': VBElement;
    'star-rating': VBElement;
    'status-message': HTMLElement;
    'status-wc': VBElement;
    'stepper-wc': VBElement;
    'tab-set': VBElement;
    'text-divider': HTMLElement;
    'text-reader': VBElement;
    'theme-picker': VBThemePickerElement;
    'time-index': VBElement;
    'time-picker': VBElement;
    'toast-msg': VBElement;
    'token-swatch': HTMLElement;
    'tool-tip': VBElement;
    'topic-map': VBElement;
    'tour-step': HTMLElement;
    'trust-filter': VBElement;
    'user-avatar': HTMLElement;
    'vb-block-handle': HTMLElement;
    'vb-canvas': HTMLElement;
    'vb-composer': HTMLElement;
    'vb-inspector': HTMLElement;
    'version-switcher': VBElement;
    'video-player': VBElement;
    'watch-wc': VBElement;
    'week-view': VBElement;
    'youtube-player': VBElement;
  }

  // Command system
  /** A registered command entry in the palette/shortcut system */
  interface VBCommandEntry {
    element: Element;
    label: string;
    group: string;
    icon: string | null;
    shortcut: string | null;
    unbind: Function | null;
  }

  /** The command registry exposed on window.__commandRegistry */
  interface VBCommandRegistry {
    getRegisteredCommands?: () => Map<string, VBCommandEntry[]>;
    scanAutoDiscoverable?: () => VBAutoDiscoverEntry[];
  }

  /** An auto-discovered command entry (nav links, headings) */
  interface VBAutoDiscoverEntry {
    element: Element;
    label: string;
    group: string;
    icon: string | null;
    shortcut: string | null;
    auto: boolean;
    action: Function | null;
  }

  // Charts
  /** A single data point for chart creation */
  interface VBChartDataItem {
    label: string;
    value: number;
    displayValue?: string;
    series?: string;
  }

  /** Modifier flags for chart appearance */
  interface VBChartModifiers {
    labels?: boolean;
    legend?: boolean;
    tooltip?: boolean;
    gap?: string;
    size?: string;
  }

  /** Options for charts.create() and charts.createPie() */
  interface VBChartOptions {
    container: string | Element;
    type?: string;
    caption: string;
    data: VBChartDataItem[];
    modifiers?: VBChartModifiers;
  }

  /** Options for charts.animate() */
  interface VBChartAnimationOptions {
    duration?: number;
    delay?: number;
    stagger?: number;
  }

  // Gestures
  /** Options for addSwipeListener() */
  interface VBSwipeOptions {
    threshold?: number;
    restraint?: number;
    timeout?: number;
  }

  /** Options for makeSwipeable() */
  interface VBSwipeableOptions {
    threshold?: number;
    direction?: 'horizontal' | 'vertical';
    removeOnDismiss?: boolean;
  }

  /** Options for addPullToRefresh() */
  interface VBPullToRefreshOptions {
    threshold?: number;
    maxPull?: number;
  }

  /** Options for addLongPress() */
  interface VBLongPressOptions {
    duration?: number;
    hapticFeedback?: boolean;
    blockContextMenu?: boolean;
  }

  // Form field enhancements
  /** A parsed password-strength rule */
  interface VBPasswordRule {
    type: string;
    param?: number;
    label: string;
  }

  // Geo-map custom properties on images
  /** An HTMLImageElement with world-pixel coordinates for map tiles */
  interface VBMapImage extends HTMLImageElement {
    _wx: number;
    _wy: number;
  }

  // Wizard form augmentation
  /** A form element augmented with wizard controller methods */
  interface VBWizardForm extends HTMLFormElement {
    wizardController: {
      goTo: (index: number) => void;
      next: () => void;
      prev: () => void;
      reset: () => void;
    };
    wizardGoTo: (index: number) => void;
    wizardNext: () => void;
    wizardPrev: () => void;
    wizardReset: () => void;
  }

  // VBMath global
  /** Global math equation registry */
  interface VBMathGlobal {
    equations: Array<{ id: string; number: number; latex: string }>;
  }

  // Theme
  /** Visitor color-mode preference. */
  type VBThemeMode = 'auto' | 'light' | 'dark';

  /** Resolved effective color scheme applied to `data-mode`. */
  type VBEffectiveMode = 'light' | 'dark';

  /**
   * Theme preferences stored in localStorage. The root-attribute keys
   * (accent … backdropChrome) are null when the visitor never chose a value:
   * the page's authored <html data-*> attribute is then the default.
   */
  interface VBThemePrefs {
    mode: VBThemeMode;
    brand: string;
    accent: string | null;
    borderStyle: string | null;
    iconSet: string | null;
    fluid: string | null;
    backdrop: string | null;
    backdropChrome: string | null;
    pageBgType: string;
    pageBgColor: string;
    pageBgGradStart: string;
    pageBgGradEnd: string;
    pageBgGradDir: string;
    /** Storage schema version (2 = null means "page default"). */
    v?: number;
  }

  /** Theme state as applied: root-attribute keys resolved (pref → authored). */
  interface VBThemeState {
    mode: VBThemeMode;
    brand: string;
    accent: string;
    borderStyle: string;
    iconSet: string;
    fluid: string;
    backdrop: string;
    backdropChrome: string;
    pageBgType: string;
    pageBgColor: string;
    pageBgGradStart: string;
    pageBgGradEnd: string;
    pageBgGradDir: string;
    effectiveMode: VBEffectiveMode;
  }
}

export type {
  VBCommandEntry,
  VBCommandRegistry,
  VBAutoDiscoverEntry,
  VBChartDataItem,
  VBChartModifiers,
  VBChartOptions,
  VBChartAnimationOptions,
  VBSwipeOptions,
  VBSwipeableOptions,
  VBPullToRefreshOptions,
  VBLongPressOptions,
  VBPasswordRule,
  VBMapImage,
  VBWizardForm,
  VBMathGlobal,
  VBThemeMode,
  VBEffectiveMode,
  VBThemePrefs,
  VBThemeState,
};
