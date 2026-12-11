# Vanilla Breeze Conventions

This document establishes the naming, markup, token, and styling conventions for Vanilla Breeze to ensure consistency and prevent session drift.

## Core Principles

1. **Classless by default, zero utility classes** — Style bare semantic HTML elements first. Native elements support optional short, element-scoped modifier classes (`button.secondary`, `p.lead`, `nav.pills`, `article.card`). Core never ships utility-belt classes (`.p-2`, `.bg-primary`).
2. **Semantic elements first, neutral `<div>` when no landmark applies** — Prefer `<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, and `<footer>` when semantics fit. Use `<div data-layout="grid">` or `<span>` for purely structural grouping — **never** abuse landmarks like `<aside>` or `<header>` just to avoid a `<div>`.
3. **Custom elements and layouts use `data-*` attributes** — Flow layout primitives use `data-layout-*` (`data-layout-gap`, `data-layout-align`, `data-layout-min`, `data-layout-max`, `data-layout-justify`); surface custom elements use bare `data-*` (`data-variant`, `data-padding`, `data-color`, `data-max`).
4. **State uses `data-*` / `aria-*` / `:state()`** — Never use classes (`.is-loading`, `.open`) for dynamic state. See `admin/specs/component-state-conventions.md` for the boundary between public `data-*`/`aria-*` and internal `:state()`.
5. **Logical properties only** — `inline-size`, `block-size`, `padding-inline`, `margin-block`, `border-inline-start` — never physical `left`/`right`/`top`/`bottom` for layout.
6. **OKLCH colors + `light-dark()`** — Modern perceptual color space throughout, with automatic light/dark adaptation.
7. **Light DOM by default** — Web Components extend `VBElement` in Light DOM so they inherit native styles and cascade layers; `attachShadow()` is opt-in only when strict isolation is genuinely needed.

## Cascade Layer Contract (`src/main.css`)

```css
@layer tokens, reset, native-elements, custom-elements, web-components, utils, bundle-theme, bundle-effects, bundle-components;
```

- `tokens` contains custom properties only (enforced by tests).
- All 47 themes in `src/tokens/themes/` self-declare `@layer bundle-theme`.
- Unlayered author CSS always wins over every framework layer without `!important`.

## Native Element Styling

### Short Element-Scoped Modifier Classes & Data Attributes

Native element variants use short, semantic class names scoped to the element in `@layer native-elements`, or `data-*` attributes where semantic state/behavior applies (for example `table[data-striped][data-density="compact"]`). Every class in `native-elements` must be used by a demo, doc page, or framework module (enforced by `tests/unit/native-element-classes.test.js`).

```html
<!-- Correct -->
<button class="secondary">Cancel</button>
<button class="ghost">Reset</button>
<p class="lead">Introductory paragraph.</p>
<nav class="horizontal pills">...</nav>
<table data-striped data-density="compact">...</table>

<!-- Wrong (redundant element prefixing) -->
<button class="btn-secondary">Cancel</button>
<nav class="nav-horizontal nav-pills">...</nav>
```

### CSS Pattern

```css
/* Native elements use element.class scoping with nesting */
button {
  &.secondary { /* outlined variant */ }
  &.ghost     { /* transparent variant */ }
}

progress {
  &.xs { block-size: var(--size-3xs); }
  &.s  { block-size: var(--size-2xs); }
  &.m  { block-size: var(--size-xs); }

  &.success { /* green styling */ }
  &.warning { /* amber styling */ }
  &.error   { /* red styling */ }
}
```

## Layout & Custom Element Styling

### Dual Form for Layouts (`:is(layout-x, [data-layout="x"])`)

Flow layouts share one unified rule set across custom elements and `data-layout` attributes, using `data-layout-*` attributes with closed t-shirt vocabularies (`admin/specs/layout-value-vocabulary-v1.md`):

```html
<!-- Flow layouts use data-layout-* -->
<layout-stack data-layout-gap="m" data-layout-align="center">...</layout-stack>
<div data-layout="grid" data-layout-min="m" data-layout-gap="l">...</div>
<header data-layout="cluster" data-layout-justify="between" data-layout-align="center">...</header>

<!-- Surface components use bare data-* -->
<layout-card data-variant="elevated" data-padding="l">...</layout-card>
<layout-badge data-color="success">New</layout-badge>
<layout-text data-layout-measure="wide">...</layout-text>
```

### CSS Pattern

```css
layout-card {
  display: block;

  &[data-variant="elevated"] {
    box-shadow: var(--shadow-m);
  }

  &[data-padding="l"] {
    padding: var(--size-l);
  }
}
```

## Form Pattern (`<form-field>`)

Use `<form-field>` for labeled controls with validation/help messages, and `data-layout="cluster"` for button rows — not `<div class="group">` or `<div class="actions">`:

```html
<form data-layout="stack" data-layout-gap="m">
  <form-field>
    <label for="full-name">Name</label>
    <input id="full-name" name="name" type="text" required />
    <output for="full-name" class="hint">Enter your full name</output>
  </form-field>

  <div data-layout="cluster" data-layout-gap="s" data-layout-justify="end">
    <button type="submit">Save</button>
    <button type="button" class="secondary">Cancel</button>
  </div>
</form>
```

## State Management

State is expressed via `data-*` attributes, ARIA attributes, or `ElementInternals.states` (`:state()`), never classes:

```html
<!-- Correct -->
<button data-loading>Saving…</button>
<dialog open>...</dialog>
<tr data-selected>

<!-- Wrong -->
<button class="is-loading">Saving…</button>
<tr class="selected">
```

## Token Naming (`s/m/l` scale)

Scale spelling is normalized to `xs`, `s`, `m`, `l`, `xl`, `2xl`, `3xl` across all token families (no legacy `--space-*` or `--text-*` tokens):

```css
/* Spacing / Size (src/tokens/spacing.css) */
--size-unit, --size-3xs, --size-2xs, --size-xs, --size-s, --size-m, --size-l, --size-xl, --size-2xl, --size-3xl

/* Typography (src/tokens/typography.css) */
--font-sans, --font-serif, --font-mono
--font-size-xs, --font-size-s, --font-size-m, --font-size-l, --font-size-xl, --font-size-2xl, --font-size-3xl, --font-size-4xl, --font-size-5xl
--line-height-none, --line-height-tight, --line-height-snug, --line-height-normal, --line-height-relaxed, --line-height-loose
--measure-narrow, --measure-normal, --measure-wide

/* Colors (src/tokens/colors.css) */
--color-text, --color-text-muted, --color-text-subtle, --color-text-inverted
--color-background, --color-surface, --color-surface-raised, --color-surface-sunken
--color-border, --color-border-strong, --color-border-subtle
--color-primary, --color-secondary, --color-accent, --color-interactive
--color-success, --color-warning, --color-error, --color-info

/* Radius & Borders (src/tokens/borders.css) */
--border-width-thin, --border-width-medium, --border-width-thick
--radius-xs, --radius-s, --radius-m, --radius-l, --radius-xl, --radius-2xl, --radius-full, --radius-inner

/* Shadows (src/tokens/shadows.css) */
--shadow-xs, --shadow-s, --shadow-m, --shadow-l, --shadow-xl, --shadow-2xl, --shadow-inner, --shadow-none, --shadow-flush

/* Breakpoints (src/tokens/breakpoints.css) */
--bp-s, --bp-m, --bp-l

/* Motion (src/tokens/motion.css) */
--duration-instant, --duration-fast, --duration-normal, --duration-slow, --duration-slower
--ease-default, --ease-in, --ease-out
```

## Logical Properties

Always use CSS logical properties for layout:

```css
/* Correct */
inline-size: 100%;
block-size: auto;
padding-inline: var(--size-m);
padding-block: var(--size-s);
margin-inline-start: auto;
border-block-end: 1px solid var(--color-border);

/* Wrong */
width: 100%;
height: auto;
padding-left: var(--size-m);
padding-right: var(--size-m);
margin-left: auto;
border-bottom: 1px solid var(--color-border);
```

## Color Format

Use OKLCH (and `light-dark()` for adaptive tokens) for all color values:

```css
/* Correct */
color: oklch(50% 0.15 250);
background: light-dark(oklch(98% 0.01 250), oklch(18% 0.01 250));

/* Wrong */
color: #0066cc;
background: rgb(240, 240, 240);
```

## Quick Reference

| Surface | Configuration | State | Example |
|---------|---------------|-------|---------|
| Native (`<button>`, `<nav>`, `<table>`) | Short element-scoped classes or `data-*` | `data-*` / `aria-*` | `<nav class="horizontal pills">` |
| Flow layout (`layout-*`, `[data-layout]`) | `data-layout-*` | — | `<div data-layout="grid" data-layout-min="m" data-layout-gap="l">` |
| Surface custom element (`<layout-card>`, `<layout-badge>`) | Bare `data-*` | `data-*` | `<layout-card data-variant="elevated" data-padding="l">` |
| Web component (`<tab-set>`, `<data-table>`) | `data-*` / properties (`.rows`, `.items`, `.value`) | `data-*` / `aria-*` / `:state()` | `<data-table>` |

## Invariants (Never Break These)

1. **Never** ship utility-belt classes in core (`@layer native-elements` / `@layer utils`) or use redundant element-prefixed classes (`btn-secondary`).
2. **Never** misuse semantic HTML landmarks (`<aside>`, `<header>`) just to avoid a neutral `<div data-layout="...">`.
3. **Never** use classes for dynamic state (use `data-*`, `aria-*`, or `:state()`).
4. **Never** use physical CSS properties for layout (`left`, `right`, `top`, `bottom`).
5. **Never** reference removed `--space-*` or `--text-*` tokens (use `--size-*` and `--font-size-*`).
6. **Always** use OKLCH for colors and keep `src/tokens/` strictly custom-properties-only.
