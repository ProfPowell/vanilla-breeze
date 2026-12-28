/**
 * Vanilla Breeze Labs JavaScript
 *
 * Experimental components and utilities for the Vanilla Breeze design system.
 * These features are in development and may change or be removed.
 */

import { SoundManager } from '../lib/sound-manager.js';

/**
 * Stagger Animation Controller
 *
 * Programmatically control stagger animations.
 *
 * @example
 * // Replay stagger animation
 * VBLabs.stagger.replay(container);
 *
 * // Set custom delay
 * VBLabs.stagger.setDelay(100);
 */
class StaggerController {
  constructor() {
    this.delay = 50;
  }

  setDelay(ms) {
    this.delay = ms;
    document.documentElement.style.setProperty(
      '--motion-stagger-delay',
      `${ms}ms`
    );
    return this;
  }

  replay(container) {
    if (!container) return this;

    const children = container.children;
    for (const child of children) {
      child.style.animation = 'none';
      void child.offsetWidth; // Force reflow
      child.style.animation = '';
    }
    return this;
  }
}

/**
 * VBLabs namespace
 *
 * Access experimental features through this namespace.
 */
const VBLabs = {
  sound: SoundManager,
  stagger: new StaggerController(),

  /**
   * Initialize Labs features
   *
   * Call this after DOM is ready to enable auto-features.
   */
  init() {
    // Auto-bind sound to elements with data-labs-sound attribute
    document.querySelectorAll('[data-labs-sound]').forEach((el) => {
      el.addEventListener('click', () => {
        const name = /** @type {HTMLElement} */ (el).dataset.labsSound;
        if (name) this.sound.play(/** @type {Parameters<typeof SoundManager.play>[0]} */ (name));
      });
    });

    console.log('Vanilla Breeze Labs initialized');
    return this;
  },
};

// Export for ES modules
export { VBLabs, SoundManager, StaggerController };

// Also attach to window for script tag usage
if (typeof window !== 'undefined') {
  window.VBLabs = VBLabs;
}
