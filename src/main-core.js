/**
 * Vanilla Breeze — Core JS Bundle (slim)
 *
 * Includes ThemeManager, core web components, and essential utility inits.
 * For niche/heavy components, add vanilla-breeze-extras.js separately.
 *
 * Usage:
 *   <script type="module" src="/cdn/vanilla-breeze-core.js"></script>
 *   <!-- Optional: -->
 *   <script type="module" src="/cdn/vanilla-breeze-extras.js"></script>
 */

import { ThemeManager } from './lib/theme-manager.js';
import './custom-elements/register.js';
import './web-components/core.js';
import './utils/tooltip-init.js';
import './utils/view-transition-init.js';
// VB effects runtime + its built-in registrations. The runtime (vb.js) reaches
// this bundle through web-components/core.js (reveal, highlight); the trigger
// handlers and data-transition presets must ship with it, or every
// data-trigger leaves its element unactivated and every preset unnamed.
// tests/unit/effects-bundle-parity.test.js enforces this for every entry.
import './lib/vb.js';
import './lib/vb-triggers.js';
import './lib/vb-transitions.js';
// Progress ring upscale — static in every entry, self-guards via
// MutationObserver so it also catches rings rendered after boot.
import './utils/progress-ring-init.js';
import { initExternalThemeSync } from './utils/external-theme-sync.js';
import { runCoreGuards } from './lib/lazy-guards.js';
import { initStickyManager } from './lib/sticky-manager.js';
import { initFormCoordinator } from './lib/form-coordinator.js';
import { initFormFieldEnhancements } from './lib/form-field-enhancements.js';
import { initBotProtection } from './lib/bot-protection.js';
import './lib/sw-register.js';
import { Analytics } from './lib/analytics.js';
import { wireAnalyticsEvents } from './utils/analytics-init.js';
export { Analytics } from './lib/analytics.js';
// Public storage and service APIs (also on window.VB.store / VB.service)
export { VBStore } from './lib/vb-store.js';
export { VBService, VBServiceError } from './lib/vb-service.js';
// Theme API (also on window.VB.themeManager). init() already ran on load.
export { ThemeManager };
// Locale helpers and the string-swap class, for application code that formats
// or translates alongside the library.
export {
  VbI18n, getLocale, usableLocale, isRTL,
  formatList, formatDisplayName, formatDuration, formatDateRange,
} from './lib/i18n.js';
// The shared screen-reader live region the components announce through.
export { announce } from './lib/announce.js';
// Line diff of two strings, and its <ins>/<del> rendering for a <change-set>.
export { diffLines, renderDiffFragment } from './utils/text-diff.js';

// Initialize theme system early to prevent FOUC
await ThemeManager.init();

// Initialize sticky system if enabled (must run before layout settles)
if (document.documentElement.hasAttribute('data-sticky')) initStickyManager();

// Sync external components (browser-window, code-block) with theme
initExternalThemeSync();

// Form validation coordinator (CSS :user-valid/:user-invalid still work without JS)
initFormCoordinator();

// Enhance form fields (password toggle, etc.)
initFormFieldEnhancements();

// Bot protection (honeypot + behavioral scoring)
initBotProtection();

// Analytics — disabled by default in library bundles so consumer sites never
// get console spam, history patching, or unsolicited pings. Enable via
// `window.vbAnalyticsConfig = { transport: 'beacon', siteId: '...' }` before
// this script runs, or call `Analytics.init({ transport: 'beacon', ... })`
// afterwards.
const analyticsConfig = {
  ...globalThis.vbAnalyticsConfig,
  siteId:    globalThis.vbAnalyticsConfig?.siteId    ?? 'default',
  transport: globalThis.vbAnalyticsConfig?.transport ?? 'disabled',
  endpoint:  globalThis.vbAnalyticsConfig?.endpoint  ?? '/api/analytics',
};
Analytics.init(analyticsConfig);
wireAnalyticsEvents();

// Optional observability modules — only loaded when analytics is enabled.
if (analyticsConfig.transport !== 'disabled') {
  import('./utils/analytics-vitals-init.js');
  import('./utils/analytics-errors-init.js');
  import('./utils/analytics-buffer-init.js');
}

// Conditional enhancement imports, from the shared table in
// lib/lazy-guards.js. This entry gets the 'core' tier: every guard except
// the heavy extras-tier ones (markdown editing, emoji data, annotation
// highlights, prototyping fillers), which a core-only page cannot use.
//
// This file used to carry two hand-copied guards while main.js carried
// nineteen, so seventeen enhancements — gestures, focus-trap, loading
// buttons, floating labels, hotkeys, the email/newsletter forms, paged and
// sortable collections — were dead on every page loading the core bundle,
// which is what the production docs site ships. Same failure mode as the
// page-watch button that shipped broken on vanilla-breeze.com.
runCoreGuards();
