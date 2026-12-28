#!/usr/bin/env node
/**
 * Build metadata table for `src/labs/vb-tune.js`.
 *
 * Reads `src/htmlvalidate/elements.cjs` (never modifies it) and emits
 * `src/labs/vb-tune-meta.json` with:
 *   - `globalAttrs`: global layout & VB data attributes with enum/boolean specs
 *   - `elementAttrs`: per-element enum/boolean attributes from elements.cjs
 *   - `tokens`: curated min/max/step/unit/options/control metadata for VB tokens
 *
 * Run: npm run build:tune-meta
 */

import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ALL_THEMES, ACCESSIBILITY_THEMES, COLOR_ACCENTS } from '../src/lib/theme-data.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DEFAULT_ELEMENTS_PATH = resolve(ROOT, 'src/htmlvalidate/elements.cjs');
const DEFAULT_OUT_PATH = resolve(ROOT, 'src/labs/vb-tune-meta.json');

/** @typedef {{ enum?: string[], boolean?: boolean, omit?: boolean }} AttrMeta */
/** @typedef {{ value: string, label: string }} SelectOption */
/**
 * @typedef {{
 *   control: 'range' | 'number' | 'select' | 'color' | 'text',
 *   min?: number,
 *   max?: number,
 *   step?: number,
 *   unit?: string,
 *   options?: SelectOption[]
 * }} TokenMeta
 */
/**
 * @typedef {{
 *   globalAttrs: Record<string, AttrMeta>,
 *   elementAttrs: Record<string, Record<string, AttrMeta>>,
 *   tokens: Record<string, TokenMeta>
 * }} TuneMeta
 */

/** @type {SelectOption[]} */
const EASING_OPTIONS = [
  { value: 'var(--ease-3)', label: 'Standard (--ease-3)' },
  { value: 'var(--ease-in-2)', label: 'Ease In (--ease-in-2)' },
  { value: 'var(--ease-out-3)', label: 'Ease Out (--ease-out-3)' },
  { value: 'var(--ease-elastic-1)', label: 'Elastic Soft (--ease-elastic-1)' },
  { value: 'var(--ease-elastic-2)', label: 'Elastic Bouncy (--ease-elastic-2)' },
];

/**
 * Common global VB data attributes not declared on `elements['*']`.
 * Vocabularies match `src/lib/theme-data.js`, `src/tokens/colors.css`,
 * `src/utils/surface-types.css`, and `src/tokens/fluid.css`.
 *
 * @type {Record<string, AttrMeta>}
 */
const EXTRA_GLOBAL_ATTRS = {
  'data-theme': {
    enum: [
      ...new Set([
        ...ALL_THEMES.map((theme) => theme.id),
        ...ACCESSIBILITY_THEMES.map((theme) => theme.id),
      ]),
    ],
    omit: true,
  },
  'data-accent': {
    enum: [...new Set(COLOR_ACCENTS.map((accent) => accent.id))],
    omit: true,
  },
  'data-mode': {
    enum: ['light', 'dark'],
  },
  'data-surface': {
    enum: ['frosted', 'tinted', 'ghost', 'transparent', 'paper', 'dots', 'grid', 'lines', 'kraft'],
  },
  'data-fluid': {
    enum: ['default', 'compact', 'spacious'],
    omit: true,
  },
};

/**
 * Curated control ranges and types for VB design tokens.
 *
 * @type {Record<string, TokenMeta>}
 */
const CURATED_TOKENS = {
  // Seed hues / lightness / chroma
  '--hue-primary': { control: 'range', min: 0, max: 360, step: 1, unit: '' },
  '--hue-secondary': { control: 'range', min: 0, max: 360, step: 1, unit: '' },
  '--hue-accent': { control: 'range', min: 0, max: 360, step: 1, unit: '' },
  '--lightness-primary': { control: 'range', min: 10, max: 90, step: 1, unit: '%' },
  '--lightness-secondary': { control: 'range', min: 10, max: 90, step: 1, unit: '%' },
  '--lightness-accent': { control: 'range', min: 10, max: 90, step: 1, unit: '%' },
  '--chroma-primary': { control: 'range', min: 0, max: 0.37, step: 0.005, unit: '' },
  '--chroma-secondary': { control: 'range', min: 0, max: 0.37, step: 0.005, unit: '' },
  '--chroma-accent': { control: 'range', min: 0, max: 0.37, step: 0.005, unit: '' },
  '--chroma-surface-tint': { control: 'range', min: 0, max: 0.37, step: 0.005, unit: '' },

  // Radii & layout lengths
  '--radius-s': { control: 'range', min: 0, max: 16, step: 1, unit: 'px' },
  '--radius-m': { control: 'range', min: 0, max: 32, step: 1, unit: 'px' },
  '--radius-l': { control: 'range', min: 0, max: 48, step: 1, unit: 'px' },
  '--size-unit': { control: 'range', min: 0.15, max: 0.5, step: 0.0125, unit: 'rem' },
  '--sidebar-width': { control: 'range', min: 10, max: 28, step: 0.5, unit: 'rem' },
  '--measure-normal': { control: 'range', min: 40, max: 85, step: 1, unit: 'ch' },
  '--content-normal': { control: 'range', min: 40, max: 90, step: 2, unit: 'rem' },

  // Shape & effect @property tokens
  '--shape-depth': { control: 'range', min: 0, max: 120, step: 2, unit: 'px' },
  '--shape-bevel': { control: 'range', min: 0, max: 60, step: 2, unit: 'px' },
  '--shape-border': { control: 'range', min: 0, max: 16, step: 1, unit: 'px' },
  '--vb-neon-intensity': { control: 'range', min: 0, max: 2, step: 0.05, unit: '' },
  '--vb-outline-intensity': { control: 'range', min: 0, max: 2, step: 0.05, unit: '' },
  '--vb-rainbow-hue': { control: 'range', min: 0, max: 360, step: 1, unit: 'deg' },
  '--vb-border-angle': { control: 'range', min: 0, max: 360, step: 1, unit: 'deg' },
  '--spotlight-x': { control: 'range', min: 0, max: 100, step: 1, unit: '%' },
  '--spotlight-y': { control: 'range', min: 0, max: 100, step: 1, unit: '%' },

  // Motion durations
  '--duration-instant': { control: 'range', min: 0, max: 1000, step: 25, unit: 'ms' },
  '--duration-fast': { control: 'range', min: 0, max: 1000, step: 25, unit: 'ms' },
  '--duration-normal': { control: 'range', min: 0, max: 1000, step: 25, unit: 'ms' },
  '--duration-slow': { control: 'range', min: 0, max: 1000, step: 25, unit: 'ms' },
  '--duration-slower': { control: 'range', min: 0, max: 1000, step: 25, unit: 'ms' },

  // Motion easings
  '--ease-default': { control: 'select', options: EASING_OPTIONS },
  '--ease-in': { control: 'select', options: EASING_OPTIONS },
  '--ease-out': { control: 'select', options: EASING_OPTIONS },
  '--ease-3': { control: 'select', options: EASING_OPTIONS },
  '--ease-in-2': { control: 'select', options: EASING_OPTIONS },
  '--ease-out-3': { control: 'select', options: EASING_OPTIONS },
  '--ease-elastic-1': { control: 'select', options: EASING_OPTIONS },
  '--ease-elastic-2': { control: 'select', options: EASING_OPTIONS },

  // Color tokens
  '--color-primary': { control: 'color' },
  '--color-secondary': { control: 'color' },
  '--color-accent': { control: 'color' },
  '--color-surface': { control: 'color' },
  '--color-background': { control: 'color' },
};

/**
 * Extract normalized enum/boolean metadata for a single html-validate attribute spec.
 *
 * @param {Record<string, unknown>} spec
 * @returns {AttrMeta | null}
 */
function normalizeAttrSpec(spec) {
  if (!spec || typeof spec !== 'object') return null;

  /** @type {AttrMeta} */
  const out = {};
  if (Array.isArray(spec.enum)) {
    const values = spec.enum.filter((v) => typeof v === 'string');
    if (values.length > 0) out.enum = values;
  }
  if (spec.boolean === true) {
    out.boolean = true;
  }
  if (!out.enum && !out.boolean) return null;
  if (spec.omit === true) {
    out.omit = true;
  }
  return out;
}

/**
 * Extract normalized enum/boolean attributes from an element's attributes map.
 *
 * @param {Record<string, Record<string, unknown>> | undefined} attrs
 * @returns {Record<string, AttrMeta>}
 */
function extractAttrs(attrs) {
  /** @type {Record<string, AttrMeta>} */
  const out = {};
  if (!attrs || typeof attrs !== 'object') return out;
  for (const [name, spec] of Object.entries(attrs)) {
    const normalized = normalizeAttrSpec(spec);
    if (normalized) out[name] = normalized;
  }
  return out;
}

/**
 * Build the `vb-tune-meta.json` payload from an html-validate elements table.
 *
 * @param {Record<string, { attributes?: Record<string, Record<string, unknown>> }>} elements
 * @returns {TuneMeta}
 */
export function buildTuneMeta(elements) {
  /** @type {Record<string, AttrMeta>} */
  const globalAttrs = extractAttrs(elements['*']?.attributes);

  for (const [name, spec] of Object.entries(EXTRA_GLOBAL_ATTRS)) {
    if (!globalAttrs[name]) {
      globalAttrs[name] = structuredClone(spec);
    }
  }

  /** @type {Record<string, Record<string, AttrMeta>>} */
  const elementAttrs = {};
  for (const [tag, def] of Object.entries(elements)) {
    if (tag === '*') continue;
    const extracted = extractAttrs(def?.attributes);
    if (Object.keys(extracted).length > 0) {
      elementAttrs[tag] = extracted;
    }
  }

  return {
    globalAttrs,
    elementAttrs,
    tokens: structuredClone(CURATED_TOKENS),
  };
}

/**
 * Load `src/htmlvalidate/elements.cjs` and write `src/labs/vb-tune-meta.json`.
 *
 * @param {{ elementsPath?: string, outPath?: string }} [options]
 * @returns {TuneMeta}
 */
export function writeTuneMeta(options = {}) {
  const elementsPath = options.elementsPath ?? DEFAULT_ELEMENTS_PATH;
  const outPath = options.outPath ?? DEFAULT_OUT_PATH;
  const require = createRequire(import.meta.url);
  const elements = require(elementsPath);
  const meta = buildTuneMeta(elements);
  writeFileSync(outPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
  return meta;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const meta = writeTuneMeta();
  const globalCount = Object.keys(meta.globalAttrs).length;
  const elementCount = Object.keys(meta.elementAttrs).length;
  const tokenCount = Object.keys(meta.tokens).length;
  console.log(
    `Built src/labs/vb-tune-meta.json (${globalCount} global attrs, ${elementCount} elements, ${tokenCount} tokens)`,
  );
}
