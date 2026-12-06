import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePath, toStructure } from '../../src/lib/form-request.js';

const VECTORS = JSON.parse(readFileSync('tests/fixtures/form-contract/paths.json', 'utf8'));
/** Compare as JSON: the structure has no prototypes, the expectation has. */
const plain = (value) => JSON.parse(JSON.stringify(value));

describe('name paths (client)', () => {
  for (const vector of VECTORS) {
    it(`[${vector.name.split(' ')[0]}] ${vector.name}`, () => {
      assert.deepEqual(plain(toStructure(vector.entries)), vector.expect);
      assert.equal(/** @type {any} */ ({}).polluted, undefined);
    });
  }

  it('[F-N1 F-N2] parsePath gives segments, or null for a name to use whole', () => {
    assert.deepEqual(parsePath('items[0][sku]'), ['items', 0, 'sku']);
    assert.deepEqual(parsePath('tags[]'), ['tags', '']);
    assert.equal(parsePath('a[b'), null);
    assert.equal(parsePath('a[1000]'), null);
  });
});
