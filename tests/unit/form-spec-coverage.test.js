/**
 * Every rule of the form submission contract is named by a test.
 *
 * A rule in admin/specs/form-submission-v1.md has an id (F-M1, F-R7 …), and
 * a test that pins a rule carries the id in its title, in square brackets.
 * This fails when a rule is added to the contract and no test names it, or
 * when the number of rules changes without this file being told.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const spec = readFileSync('admin/specs/form-submission-v1.md', 'utf8');
const rules = [...spec.matchAll(/^\| (F-[A-Z]\d+) \|/gm)].map((m) => m[1]);
const tests = ['tests/unit', 'tests/components']
  .flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => join(dir, f)))
  .filter((file) => !file.endsWith('form-spec-coverage.test.js'))
  .map((file) => readFileSync(file, 'utf8')).join('\n')
  // The name-path vectors are tests too: each is run under its own name.
  + readFileSync('tests/fixtures/form-contract/paths.json', 'utf8');

test('the contract has its 69 rules, each with an id of its own', () => {
  assert.equal(rules.length, 69);
  assert.equal(new Set(rules).size, rules.length);
});

test('every rule of the contract is named by a test', () => {
  const unnamed = rules.filter((id) => !new RegExp(`\\b${id}\\b`).test(tests));
  assert.deepEqual(unnamed, []);
});
