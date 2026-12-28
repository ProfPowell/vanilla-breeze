/**
 * Regression checks for --sidebar-width registration and layout-sidebar wiring:
 *   - Per CSS Properties & Values Level 1, <length> @property initial-value must
 *     be computationally independent (absolute units like px, never rem/em),
 *     otherwise browsers silently drop the @property rule.
 *   - layout-sidebar must read var(--sidebar-width, ...) into --_sidebar-basis
 *     while keeping data-layout-sidebar-width="narrow|normal|wide" overrides.
 *
 * Run: node --test tests/unit/sidebar-width.test.js
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import postcss from 'postcss';

const repo = resolve(import.meta.dirname, '../..');
const parse = (rel) => postcss.parse(readFileSync(join(repo, rel), 'utf8'), { from: rel });

const ABSOLUTE_LENGTH_RE = /^-?(?:\d+|\d*\.\d+)(?:px|cm|mm|q|in|pc|pt)$|^0$/i;

/** Parse @property rules in a stylesheet into Map<name, { syntax, inherits, initialValue }>. */
function getPropertyRules(rel) {
  const props = new Map();
  parse(rel).walkAtRules('property', (rule) => {
    const info = { syntax: '', inherits: '', initialValue: '' };
    rule.walkDecls((decl) => {
      const val = decl.value.trim();
      if (decl.prop === 'syntax') info.syntax = val.replace(/^['"]|['"]$/g, '');
      else if (decl.prop === 'inherits') info.inherits = val;
      else if (decl.prop === 'initial-value') info.initialValue = val;
    });
    props.set(rule.params.trim(), info);
  });
  return props;
}

describe('--sidebar-width @property registration', () => {
  it('registers --sidebar-width with a computationally independent px initial-value', () => {
    const props = getPropertyRules('src/properties.css');
    const sidebar = props.get('--sidebar-width');
    assert.ok(sidebar, '@property --sidebar-width must be registered in src/properties.css');
    assert.equal(sidebar.syntax, '<length>');
    assert.equal(sidebar.inherits, 'true');
    assert.equal(sidebar.initialValue, '256px');
  });

  it('uses only computationally independent absolute units on all <length> @property rules', () => {
    const props = getPropertyRules('src/properties.css');
    const lengthProps = [...props.entries()].filter(([, info]) => info.syntax === '<length>');
    assert.ok(lengthProps.length >= 4, 'expected multiple <length> @property registrations');

    const invalid = [];
    for (const [name, info] of lengthProps) {
      if (!ABSOLUTE_LENGTH_RE.test(info.initialValue)) {
        invalid.push(`${name}: initial-value "${info.initialValue}" is not an absolute <length>`);
      }
    }
    assert.deepEqual(invalid, []);
  });
});

describe('layout-sidebar --sidebar-width wiring', () => {
  it('reads var(--sidebar-width) into --_sidebar-basis and preserves width attribute overrides', () => {
    const root = parse('src/custom-elements/layout-sidebar/styles.css');
    let hostBasis = null;
    const overrides = new Map();

    root.walkDecls('--_sidebar-basis', (decl) => {
      if (decl.parent?.type !== 'rule') return;
      const sel = decl.parent.selector.trim();
      const val = decl.value.trim();
      if (sel === ':is(layout-sidebar, [data-layout="sidebar"])') {
        hostBasis = val;
      } else {
        const match = sel.match(/data-layout-sidebar-width="(narrow|normal|wide)"/);
        if (match) overrides.set(match[1], val);
      }
    });

    assert.ok(hostBasis, 'expected --_sidebar-basis declaration on layout-sidebar host');
    assert.match(
      hostBasis,
      /^var\(--sidebar-width\b/,
      `expected --_sidebar-basis to read var(--sidebar-width), got: ${hostBasis}`,
    );

    assert.equal(overrides.get('narrow'), '12rem');
    assert.equal(overrides.get('normal'), '16rem');
    assert.equal(overrides.get('wide'), '20rem');
  });
});
