import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parsePath, toStructure, coerceValue,
  classify, keyPath, readErrors, retryDelay, isHtmlType, isJsonType, isXhtmlType, isSameOrigin, decodeBody,
} from '../../src/lib/form-request.js';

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

describe('the package export vanilla-breeze/form-request', () => {
  it('the built module is the same code', async () => {
    const source = await import('../../src/lib/form-request.js');
    // The address is computed, so the type checker does not read the minified build.
    const built = await import(new URL('../../dist/cdn/form-request.js', import.meta.url).href);
    assert.deepEqual(built.parsePath('items[0][sku]'), ['items', 0, 'sku']);
    assert.deepEqual(Object.keys(built).sort(), Object.keys(source).sort());
    assert.deepEqual(built.coerceValue('1.234,5', 'number', 'de'), { ok: true, value: 1234.5 });
  });

  it('is what package.json names', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    const entry = pkg.exports['./form-request'];
    const target = typeof entry === 'string' ? entry : entry?.import;
    assert.equal(target, './dist/cdn/form-request.js');
  });

  it('imports nothing, so another library can take the file as it is', () => {
    const source = readFileSync('src/lib/form-request.js', 'utf8');
    assert.doesNotMatch(source, /^\s*import\s/m);
    assert.doesNotMatch(source, /\bimport\s*\(/);
  });
});

describe('coerceValue', () => {
  const ok = (value) => ({ ok: true, value });
  const FAIL = { ok: false };
  const NBSP = '\u{a0}';
  const NARROW = '\u{202f}';

  it('[F-J9] string keeps the text, empty included', () => {
    assert.deepEqual(coerceValue(' a ', 'string'), ok(' a '));
    assert.deepEqual(coerceValue('', 'string'), ok(''));
  });

  it('[F-J9] number: a number as it is written in code, and null for empty text', () => {
    /** @type {[string, number | null][]} */
    const read = [['3.5', 3.5], ['-2', -2], ['+7', 7], [' 42 ', 42], ['.5', 0.5], ['1e3', 1000], ['0', 0], ['', null], ['   ', null]];
    for (const [text, value] of read) {
      assert.deepEqual(coerceValue(text, 'number'), ok(value), JSON.stringify(text));
    }
    for (const text of ['abc', '1,5', '1.2.3', '0x10', 'Infinity', 'NaN', '1e999', '--1', '1 000', '٣']) {
      assert.deepEqual(coerceValue(text, 'number'), FAIL, JSON.stringify(text));
    }
  });

  it('[F-J9] integer: a whole number that a JSON number can hold exactly', () => {
    /** @type {[string, number | null][]} */
    const read = [['7', 7], ['-3', -3], ['7.0', 7], ['', null], ['9007199254740991', 9007199254740991]];
    for (const [text, value] of read) {
      assert.deepEqual(coerceValue(text, 'integer'), ok(value), JSON.stringify(text));
    }
    for (const text of ['1.5', 'abc', '9007199254740993', '12345678901234567890']) {
      assert.deepEqual(coerceValue(text, 'integer'), FAIL, JSON.stringify(text));
    }
  });

  it('[F-J9] boolean: four words for each, in any case; empty is false', () => {
    for (const text of ['true', '1', 'on', 'yes', 'TRUE', ' Yes ']) assert.deepEqual(coerceValue(text, 'boolean'), ok(true), text);
    for (const text of ['false', '0', 'off', 'no', 'No', '']) assert.deepEqual(coerceValue(text, 'boolean'), ok(false), text);
    for (const text of ['maybe', '2', 'y']) assert.deepEqual(coerceValue(text, 'boolean'), FAIL, text);
  });

  it('[F-J9] json: any JSON text, and null for empty text', () => {
    assert.deepEqual(coerceValue('{"a":[1,true,null]}', 'json'), ok({ a: [1, true, null] }));
    assert.deepEqual(coerceValue('"text"', 'json'), ok('text'));
    assert.deepEqual(coerceValue('', 'json'), ok(null));
    assert.deepEqual(coerceValue('{a:1}', 'json'), FAIL);
  });

  it('a type it does not know cannot be coerced', () => {
    assert.deepEqual(coerceValue('1', /** @type {any} */ ('float')), FAIL);
    assert.deepEqual(coerceValue('1', /** @type {any} */ ('constructor')), FAIL);
  });

  it('[F-J13] with a locale, a number is read with that locale\'s separators', () => {
    /** @type {[string, string, number | null][]} */
    const read = [
      ['1,234.56', 'en', 1234.56],
      ['1.234,56', 'de', 1234.56],
      ['1234,5', 'de', 1234.5],
      [`1${NARROW}234,56`, 'fr', 1234.56],
      [`1${NBSP}234,56`, 'fr', 1234.56],
      ['1 234,56', 'fr', 1234.56],
      ['12,34,567.5', 'en-IN', 1234567.5],
      ['1’234.5', 'de-CH', 1234.5],
      ["1'234.5", 'de-CH', 1234.5],
      ['١٬٢٣٤٫٥', 'ar-EG', 1234.5],
      ['−5', 'en', -5],
      ['-1.234', 'de', -1234],
      ['1234', 'de', 1234],
      ['', 'de', null],
    ];
    for (const [text, locale, value] of read) {
      assert.deepEqual(coerceValue(text, 'number', locale), ok(value), `${JSON.stringify(text)} in ${locale}`);
    }
  });

  it('[F-J13] a group separator counts only where that language puts one, so no value is read a thousand times too large', () => {
    // "0.500" in a German page is half, not five hundred: German never
    // writes a group of thousands after a lone zero.
    /** @type {[string, string, number][]} */
    const read = [
      ['0.500', 'de', 0.5], ['0.125', 'de', 0.125], ['0,500', 'en', 0.5], ['0.125', 'es', 0.125],
      ['0.250', 'it', 0.25], ['0.375', 'pt-BR', 0.375], ['00.500', 'de', 0.5],
      // What the language does write stays what it means there.
      ['1.234', 'de', 1234], ['12.345', 'de', 12345], ['1,234', 'en', 1234], ['1,234', 'de', 1.234],
    ];
    for (const [text, locale, value] of read) {
      assert.deepEqual(coerceValue(text, 'number', locale), ok(value), `${JSON.stringify(text)} in ${locale}`);
    }
  });

  it('[F-J13] a number written another common way is read when it can mean only one thing', () => {
    /** @type {[string, string, number][]} */
    const read = [
      // A full stop for the decimal in a language that writes a comma, and the other way round:
      // a phone's decimal key follows the device, not the page.
      ['3.5', 'de', 3.5], ['1234.56', 'de', 1234.56], ['1.5', 'de', 1.5], ['3,5', 'en', 3.5], ['1234,56', 'en', 1234.56],
      ...['fr', 'nl', 'ru', 'pl', 'tr', 'pt-BR', 'da', 'id', 'vi'].map((locale) => /** @type {[string, string, number]} */ (['1234.56', locale, 1234.56])),
      ['1234.56', 'en-ZA', 1234.56], ['-0,5', 'en', -0.5], [',5', 'en', 0.5], ['5,', 'en', 5], ['1,23', 'de-CH', 1.23],
      // Both marks: the last one is the decimal.
      ['1.234,56', 'en', 1234.56], ['1,234.56', 'de', 1234.56], ['1.234.567,8', 'en', 1234567.8],
      // One mark more than once can only be grouping.
      ['1.234.567', 'en', 1234567], ['1,234,567', 'de', 1234567],
      // Spaces and apostrophes only ever group.
      ['1 234,56', 'en', 1234.56], ['1 234', 'en', 1234], ["1'234.5", 'en', 1234.5], ['1 234.567', 'en', 1234.567],
      // Digits of any script, and the marks that go with them.
      ['１２３４', 'ja', 1234], ['１２．５', 'ja', 12.5], ['١٢٣٤٫٥', 'ar', 1234.5], ['١٢٣', 'ar', 123],
      ['१२३४.५', 'hi', 1234.5], ['۱۲۳', 'fa', 123], ['1,234.5', 'ar-EG', 1234.5],
    ];
    for (const [text, locale, value] of read) {
      assert.deepEqual(coerceValue(text, 'number', locale), ok(value), `${JSON.stringify(text)} in ${locale}`);
    }
  });

  it('[F-J13] a number that could mean two things, or is no number, is refused and not guessed', () => {
    for (const [text, locale] of [
      // One mark with three digits after it and more than a zero before it: a decimal or thousands.
      ['1000,000', 'en'], ['1000.000', 'de'], ['12345.678', 'de'], ['1.234', 'fr'], ['01.234', 'de'],
      // Groups that are not groups.
      ['1.2.3', 'en'], ['1,23,4', 'de'], ['1.,5', 'en'], ['1,,5', 'en'], ['1.234.56', 'en'], ['1 23', 'en'],
      // Not a number at all.
      ['1e3', 'en'], ['12abc', 'en'], [',5,', 'en'], ['--1', 'en'], ['.', 'en'], [',', 'de'], ['5%', 'en'], ['€5', 'de'],
    ]) {
      assert.deepEqual(coerceValue(text, 'number', locale), FAIL, `${JSON.stringify(text)} in ${locale}`);
    }
  });

  it('[F-J9] a whole number too large for a JSON number to hold exactly is refused under number too', () => {
    for (const locale of [undefined, 'en']) {
      assert.deepEqual(coerceValue('12345678901234567890', 'number', locale), FAIL);
      assert.deepEqual(coerceValue('9007199254740993', 'number', locale), FAIL);
      assert.deepEqual(coerceValue('9007199254740991', 'number', locale), ok(9007199254740991));
      assert.deepEqual(coerceValue('1234567890123456.5', 'number', locale), ok(1234567890123456.5));
    }
    assert.deepEqual(coerceValue('1e30', 'number'), ok(1e30));
  });

  it('[F-J13] integer follows the locale too, and a locale it cannot use is read as code', () => {
    assert.deepEqual(coerceValue('1.234', 'integer', 'de'), ok(1234));
    assert.deepEqual(coerceValue('1,5', 'integer', 'de'), FAIL);
    assert.deepEqual(coerceValue('1234.5', 'number', 'not_a_locale'), ok(1234.5));
  });
});

/** @type {Parameters<typeof classify>[0]} */
const FACTS = { status: 200, redirected: false, html: false, json: false, location: null, retryAfter: null, mode: 'html', sameOrigin: true, containsForm: false };
/** @type {[string, Partial<Parameters<typeof classify>[0]>, string][]} */
const OUTCOMES = [
  ['F-O4', {}, 'success'],
  ['F-O4', { status: 204 }, 'success'],
  ['F-O4', { json: true }, 'success'],
  ['F-O2', { redirected: true, html: true }, 'redirect'],
  ['F-O9', { redirected: true, html: true, containsForm: true }, 'content'],
  ['F-O2', { redirected: true, json: true }, 'success'],
  ['F-O2', { redirected: true, html: true, status: 500 }, 'failure'],
  ['F-O2', { status: 204, location: '/done' }, 'redirect'],
  ['F-O2', { status: 201, location: '/done', mode: 'json' }, 'success'],
  // A REST answer: 201, the new resource's address, and the resource as JSON.
  // The address names what was made. It is not a page to go to.
  ['F-O2', { status: 201, location: '/api/items/7', json: true }, 'success'],
  ['F-O2', { status: 200, location: '/done', html: true }, 'redirect'],
  ['F-O3', { html: true }, 'content'],
  ['F-O3', { html: true, empty: true }, 'success'],
  ['F-O3', { html: true, status: 201, empty: true }, 'success'],
  ['F-O2', { redirected: true, html: true, empty: true }, 'redirect'],
  ['F-O3', { html: true, status: 422, containsForm: true }, 'content'],
  ['F-O3', { html: true, status: 422 }, 'failure'],
  ['F-O3', { html: true, mode: 'json' }, 'success'],
  ['F-O10', { html: true, containsForm: true, sameOrigin: false }, 'success'],
  ['F-O10', { html: true, status: 422, containsForm: true, sameOrigin: false }, 'failure'],
  .../** @type {[string, Partial<Parameters<typeof classify>[0]>, string][]} */ ([400, 409, 412, 422, 428].map((status) => ['F-O5', { status, json: true }, 'invalid'])),
  ['F-O5', { status: 422 }, 'failure'],
  ['F-O6', { status: 401, json: true }, 'denied'],
  ['F-O6', { status: 403 }, 'denied'],
  ['F-O7', { status: 429 }, 'busy'],
  ['F-O7', { status: 503, retryAfter: '5' }, 'busy'],
  ['F-O8', { status: 503 }, 'failure'],
  ['F-O8', { status: 413, json: true }, 'failure'],
  ['F-O8', { status: 500 }, 'failure'],
  ['F-O8', { status: 404 }, 'failure'],
];

describe('reading a response', () => {
  for (const [rule, change, outcome] of OUTCOMES) {
    it(`[${rule}] ${JSON.stringify(change)} is ${outcome}`, () => assert.equal(classify({ ...FACTS, ...change }), outcome));
  }

  it('[F-X3] a key in any notation is one path', () => {
    for (const key of ['customer[email]', 'customer.email', 'Customer.Email', '#/customer/email', '/customer/email']) {
      assert.equal(keyPath(key), 'customer.email');
    }
    for (const key of ['items[0][sku]', 'Items[0].Sku', '#/items/0/sku']) assert.equal(keyPath(key), 'items.0.sku');
    assert.equal(keyPath('tags[]'), 'tags');
    assert.equal(keyPath('#/a~1b/c~0d'), 'a/b.c~d');
    assert.equal(keyPath('#/first%20name'), 'first name');
    // A plain pointer is not percent-encoded (RFC 6901): the key really holds %20.
    assert.equal(keyPath('/first%20name'), 'first%20name');
    assert.equal(keyPath('#/50%'), '50%');
  });

  it('[F-X1 F-X4] problem JSON: pointed errors are fields, the rest is for the form', () => {
    assert.deepEqual(readErrors({
      type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'Not saved.',
      errors: [{ detail: 'Enter your name.', pointer: '#/name' }, { detail: 'Try later.' }, { detail: '  ', pointer: '#/x' }],
    }), { fields: [{ path: 'name', message: 'Enter your name.' }], form: ['Not saved.', 'Try later.'] });
  });

  it('[F-X2] a map of name to a message or a list of messages', () => {
    assert.deepEqual(readErrors({ message: 'The given data was invalid.', errors: { 'Customer.Email': ['Taken.', 'Too long.'], name: 'Required.', n: 3, bad: { a: 1 } } }), {
      fields: [{ path: 'customer.email', message: 'Taken. Too long.' }, { path: 'name', message: 'Required.' }, { path: 'n', message: '3' }],
      form: ['The given data was invalid.'],
    });
  });

  it('[F-X4] a list of plain messages under errors is for the form: none is dropped', () => {
    assert.deepEqual(readErrors({ errors: ['Name can\'t be blank', 'Email is invalid', '  ', 7, { detail: 'Enter a city.', pointer: '#/city' }] }), {
      fields: [{ path: 'city', message: 'Enter a city.' }],
      form: ['Name can\'t be blank', 'Email is invalid', '7'],
    });
  });

  it('[F-X4] a title is shown only when the problem has a type of its own', () => {
    assert.deepEqual(readErrors({ type: 'https://example.com/probs/credit', title: 'You do not have enough credit.' }).form, ['You do not have enough credit.']);
    assert.deepEqual(readErrors({ type: 'about:blank', title: 'Forbidden' }).form, []);
    assert.deepEqual(readErrors({ title: 'Forbidden' }).form, []);
    for (const junk of [null, 'text', 7, [1], { errors: 'no' }]) assert.deepEqual(readErrors(junk), { fields: [], form: [] });
  });

  it('[F-O7] Retry-After in seconds or as a date', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    assert.equal(retryDelay('120', now), 120000);
    assert.equal(retryDelay('0', now), 0);
    assert.equal(retryDelay('Sat, 05 Dec 2026 12:00:30 GMT', now), 30000);
    assert.equal(retryDelay('Sat, 05 Dec 2026 11:00:00 GMT', now), 0);
    assert.equal(retryDelay('soon', now), null);
    assert.equal(retryDelay(null, now), null);
    // Neither whole seconds nor an HTTP date, though Date.parse alone would read some of it.
    for (const stray of ['1.5', '-5', '2026-12-05', 'Dec 5 2026', 'x 12']) assert.equal(retryDelay(stray, now), null, stray);
  });

  it('content types', () => {
    assert.deepEqual(['text/html; charset=utf-8', 'application/xhtml+xml', 'text/plain', null].map(isHtmlType), [true, true, false, false]);
    assert.deepEqual(['application/json', 'application/problem+json; charset=utf-8', 'application/json-seq', null].map(isJsonType), [true, true, false, false]);
    assert.deepEqual(['application/xhtml+xml', 'Application/XHTML+XML; charset=utf-8', 'text/html', null].map(isXhtmlType), [true, true, false, false]);
  });

  it('[F-O10] an address is the page\'s own only when its origin is, and an opaque origin never is', () => {
    assert.equal(isSameOrigin('https://site.test/a?b#c', 'https://site.test'), true);
    assert.equal(isSameOrigin('https://site.test:8443/a', 'https://site.test'), false);
    assert.equal(isSameOrigin('http://site.test/a', 'https://site.test'), false);
    assert.equal(isSameOrigin('https://evil.test/a', 'https://site.test'), false);
    // A data: address has the origin "null", and so has a sandboxed page: two unknowns are not one.
    assert.equal(isSameOrigin('data:text/html,<p>hi</p>', 'null'), false);
    assert.equal(isSameOrigin('', 'https://site.test'), false);
    assert.equal(isSameOrigin('not an address', 'https://site.test'), false);
  });

  it('an answer is read in the encoding it names, as the browser would read the page', () => {
    const latin = Uint8Array.from([0x47, 0x72, 0xFC, 0xDF, 0x65]); // "Grüße" in ISO-8859-1
    const utf8 = new TextEncoder().encode('Grüße');
    assert.equal(decodeBody(latin, 'text/html; charset=ISO-8859-1'), 'Grüße');
    assert.equal(decodeBody(latin, 'text/html;charset="windows-1252"'), 'Grüße');
    assert.equal(decodeBody(utf8, 'text/html; charset=utf-8'), 'Grüße');
    assert.equal(decodeBody(utf8, 'text/html'), 'Grüße');
    assert.equal(decodeBody(utf8, null), 'Grüße');
    // No encoding in the header: the page's own <meta> says, as it does for the browser.
    const page = (meta) => Uint8Array.from([...new TextEncoder().encode(`<!doctype html><html><head>${meta}<title>x</title></head><body>`), ...latin]);
    assert.match(decodeBody(page('<meta charset="iso-8859-1">'), 'text/html'), /Grüße$/);
    assert.match(decodeBody(page('<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">'), 'text/html'), /Grüße$/);
    // The header wins over the page, and a name nobody knows is read as UTF-8.
    assert.match(decodeBody(Uint8Array.from([...new TextEncoder().encode('<meta charset="iso-8859-1">'), ...utf8]), 'text/html; charset=utf-8'), /Grüße$/);
    assert.equal(decodeBody(utf8, 'text/html; charset=klingon'), 'Grüße');
    // A byte order mark says most of all, and is not part of the text.
    assert.equal(decodeBody(Uint8Array.from([0xEF, 0xBB, 0xBF, ...utf8]), 'text/html; charset=iso-8859-1'), 'Grüße');
    assert.equal(decodeBody(Uint8Array.from([0xFF, 0xFE, 0x47, 0x00, 0xFC, 0x00]), 'text/html'), 'Gü');
    // JSON is UTF-8 whatever its label says (RFC 8259).
    assert.equal(decodeBody(utf8, 'application/json; charset=iso-8859-1'), 'Grüße');
    assert.equal(decodeBody(new Uint8Array(0), 'text/html'), '');
  });
});
