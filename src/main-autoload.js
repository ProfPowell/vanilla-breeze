/**
 * Vanilla Breeze — Autoloading Entry Point
 *
 * Loads core components eagerly and initializes the autoloader
 * for extras. Alternative to manually loading core.js + extras.js.
 *
 * Usage:
 *   <script type="module" src="/cdn/vanilla-breeze-autoload.js"></script>
 */

import { ThemeManager } from './lib/theme-manager.js';
import './custom-elements/register.js';
import './web-components/core.js';
import './utils/tooltip-init.js';
import './utils/view-transition-init.js';
import './utils/progress-ring-init.js';
import './utils/recently-visited-init.js';
import { initExternalThemeSync } from './utils/external-theme-sync.js';
import { runFullGuards } from './lib/lazy-guards-full.js';
import { initStickyManager } from './lib/sticky-manager.js';
import { initFormCoordinator } from './lib/form-coordinator.js';
import { initFormFieldEnhancements } from './lib/form-field-enhancements.js';
import { initBotProtection } from './lib/bot-protection.js';
import { initAutoloader } from './lib/autoloader.js';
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

// VB effects system — unified data-effect API
import { VB } from './lib/vb.js';
import './lib/vb-triggers.js';
import './lib/vb-transitions.js';
import './effects/glitch.js';
import './effects/reveal.js';
import './effects/blur-reveal.js';
import './effects/highlight.js';
import './effects/typewriter.js';
import './effects/scramble.js';
import './effects/ticker.js';
import './effects/animate-image.js';
import './effects/flipboard.js';
import './effects/stamp.js';
import './effects/rating.js';
export { VB } from './lib/vb.js';

// Initialize theme system
await ThemeManager.init();

// Initialize sticky system if enabled (must run before layout settles)
if (document.documentElement.hasAttribute('data-sticky')) initStickyManager();

// Sync external components with theme
initExternalThemeSync();

// Form validation coordinator
initFormCoordinator();
initFormFieldEnhancements();
initBotProtection();

// Analytics — disabled by default in library bundles so consumer sites never
// get console spam, history patching, or unsolicited pings. Enable via
// `window.vbAnalyticsConfig = { transport: 'beacon', siteId: '...' }` before
// this module loads, or call `Analytics.init({ transport: 'beacon', ... })`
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
// lib/lazy-guards.js. This file becomes /cdn/vanilla-breeze-autoload.js, which
// every built page loads — a guard missing here ships the feature broken on
// built pages while dev (which loads main.js directly) looks fine. Deriving
// from the table instead of hand-copying is what makes that impossible.
runFullGuards();

// Boot unified effects observer
VB.observe();

// Initialize autoloader for extras (geo-map, emoji-picker, etc.)
await initAutoloader();
