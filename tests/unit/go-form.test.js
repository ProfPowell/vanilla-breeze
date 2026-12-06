// @ts-nocheck -- request fakes
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readForm, toStructure, isNavigation, acceptsHtml, seeOther, invalid, refuse, page } from '../../functions/_lib/go/form.js';

const URL_ = 'https://site.test/save';
const post = (body, type, extra = {}) => new Request(URL_, { method: 'POST', body, headers: { 'content-type': type, ...extra } });
const FORM = 'application/x-www-form-urlencoded';
const plain = (value) => JSON.parse(JSON.stringify(value));

describe('readForm (server rule 1)', () => {
  it('[F-Z1] reads urlencoded, JSON and multipart into one structure', async () => {
    const want = { customer: { email: 'a@example.com' }, tags: ['a', 'b'] };
    const a = await readForm(post('customer%5Bemail%5D=a%40example.com&tags%5B%5D=a&tags%5B%5D=b', FORM));
    const b = await readForm(post(JSON.stringify(want), 'application/json'));
    const data = new FormData();
    data.append('customer[email]', 'a@example.com'); data.append('tags[]', 'a'); data.append('tags[]', 'b');
    const c = await readForm(new Request(URL_, { method: 'POST', body: data }));
    assert.deepEqual([a.encoding, b.encoding, c.encoding], ['urlencoded', 'json', 'multipart']);
    for (const read of [a, b, c]) assert.deepEqual(plain(read.data), want);
  });

  it('[F-Z1] reads the query for GET and DELETE', async () => {
    const read = await readForm(new Request(`${URL_}?id=7`, { method: 'DELETE' }));
    assert.deepEqual([read.method, read.encoding, plain(read.data)], ['DELETE', 'query', { id: '7' }]);
  });

  it('[F-Z1 F-Z5] _method counts on a POST only, and only for put, patch and delete', async () => {
    const put = await readForm(post('_method=PUT&title=T', FORM));
    assert.deepEqual([put.method, plain(put.data)], ['PUT', { title: 'T' }]);
    const last = await readForm(post('_method=put&_method=delete', FORM));
    assert.equal(last.method, 'DELETE');
    const trace = await readForm(post('_method=trace', FORM));
    assert.deepEqual([trace.method, plain(trace.data)], ['POST', { _method: 'trace' }]);
    const get = await readForm(new Request(`${URL_}?_method=delete`));
    assert.deepEqual([get.method, plain(get.data)], ['GET', { _method: 'delete' }]);
  });

  it('a body it cannot use is a 400 or a 413, never an exception', async () => {
    assert.deepEqual(await readForm(post('{', 'application/json')), { ok: false, status: 400, detail: 'The body is not valid JSON.' });
    assert.deepEqual(await readForm(post('[1]', 'application/json')), { ok: false, status: 400, detail: 'The body must be a JSON object.' });
    assert.deepEqual(await readForm(post('<a/>', 'text/xml')), { ok: false, status: 400, detail: 'The body is not valid JSON.' });
    assert.deepEqual(plain((await readForm(post('{"a":"1"}', 'text/plain'))).data), { a: '1' });
    assert.deepEqual(await readForm(post('a='.padEnd(40000, 'x'), FORM), { limit: 32768 }), { ok: false, status: 413, detail: 'The request is larger than 32 KB.' });
    // A declared length that lies: a fake, because Request sets the header itself.
    const lying = { method: 'POST', url: URL_, headers: new Headers({ 'content-type': FORM, 'content-length': '10' }), body: new Response('a='.padEnd(40000, 'x')).body };
    assert.equal((await readForm(lying, { limit: 32768 })).status, 413);
  });

  it('keeps a file and leaves out an empty file input', async () => {
    // Written out as a browser sends it: an empty file input is a part with
    // filename="" and no content. (Node's own FormData drops that filename.)
    const boundary = '----vbformtest';
    const body = [
      `--${boundary}`, 'Content-Disposition: form-data; name="doc"; filename="note.txt"', 'Content-Type: text/plain', '', 'hi',
      `--${boundary}`, 'Content-Disposition: form-data; name="empty"; filename=""', 'Content-Type: application/octet-stream', '', '',
      `--${boundary}`, 'Content-Disposition: form-data; name="title"', '', 'T',
      `--${boundary}--`, '',
    ].join('\r\n');
    const read = await readForm(post(body, `multipart/form-data; boundary=${boundary}`));
    assert.equal(read.data.doc.name, 'note.txt');
    assert.equal(await read.data.doc.text(), 'hi');
    assert.equal('empty' in read.data, false);
    assert.equal(read.data.title, 'T');
  });

  it('[F-N3 F-N4] names written to hurt it cost nothing', async () => {
    const deep = `a${'[b]'.repeat(40)}`;
    const read = await readForm(post(`a%5B999999999%5D=x&__proto__%5Bpolluted%5D=yes&${encodeURIComponent(deep)}=z`, FORM));
    assert.equal(read.data['a[999999999]'], 'x');
    assert.equal(read.data[deep], 'z');
    assert.equal({}.polluted, undefined);
  });

  for (const vector of JSON.parse(readFileSync('tests/fixtures/form-contract/paths.json', 'utf8'))) {
    it(`[${vector.name.split(' ')[0]}] server: ${vector.name}`, () => {
      assert.deepEqual(plain(toStructure(vector.entries)), vector.expect);
    });
  }
});

describe('answering (server rules 3 and 4)', () => {
  const nav = new Request(URL_, { method: 'POST', headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html,application/xhtml+xml', referer: 'https://site.test/form' } });
  const fetched = new Request(URL_, { method: 'POST', headers: { 'sec-fetch-mode': 'cors', accept: 'text/html, application/problem+json;q=0.9, application/json;q=0.8' } });
  const api = new Request(URL_, { method: 'POST', headers: { 'sec-fetch-mode': 'cors', accept: 'application/json, application/problem+json' } });
  const errors = [{ detail: 'Enter your <name>.', pointer: '#/name' }];

  it('tells a navigation from a fetch, and who accepts HTML', () => {
    assert.deepEqual([nav, fetched, api].map(isNavigation), [true, false, false]);
    assert.deepEqual([nav, fetched, api].map(acceptsHtml), [true, true, false]);
    assert.equal(isNavigation(new Request(URL_, { headers: { accept: 'text/html' } })), true);
  });

  it('[F-Z3] seeOther is 303 for a navigation and 204 with Location for a fetch', () => {
    assert.deepEqual([seeOther(nav, '/done').status, seeOther(nav, '/done').headers.get('location')], [303, '/done']);
    assert.deepEqual([seeOther(fetched, '/done').status, seeOther(fetched, '/done').headers.get('location')], [204, '/done']);
  });

  it('[F-Z4] invalid is 422: a rendered page, a generated page, or problem JSON', async () => {
    const rendered = invalid(fetched, { errors }, { render: () => '<form id="f"></form>' });
    assert.deepEqual([rendered.status, rendered.headers.get('content-type'), await rendered.text()], [422, 'text/html; charset=utf-8', '<form id="f"></form>']);

    const generated = invalid(nav, { detail: 'Not saved.', errors });
    const html = await generated.text();
    assert.equal(generated.status, 422);
    assert.match(html, /Enter your &lt;name&gt;\./);
    assert.match(html, /href="https:\/\/site\.test\/form"/);

    const json = invalid(fetched, { detail: 'Not saved.', errors });
    assert.equal(json.headers.get('content-type'), 'application/problem+json');
    assert.deepEqual((await json.json()).errors, errors);
    assert.equal(invalid(api, { errors }, { render: () => 'x' }).headers.get('content-type'), 'application/problem+json');
  });

  it('refuse is a page for a navigation and problem JSON otherwise; a foreign Referer is not linked', async () => {
    assert.match(await refuse(nav, 503, 'Not set up.').text(), /Not set up\./);
    assert.equal(refuse(api, 503, 'Not set up.').headers.get('content-type'), 'application/problem+json');
    const foreign = new Request(URL_, { method: 'POST', headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html', referer: 'https://evil.test/x' } });
    assert.doesNotMatch(await invalid(foreign, { errors }).text(), /evil\.test/);
  });

  it('page is a complete document with escaped text', async () => {
    const made = page(200, { title: 'Message sent', messages: ['Thank you, <Ada>.'] });
    const html = await made.text();
    assert.deepEqual([made.status, made.headers.get('content-type')], [200, 'text/html; charset=utf-8']);
    assert.match(html, /^<!doctype html>/i);
    assert.match(html, /<main>[\s\S]*<h1>Message sent<\/h1>[\s\S]*Thank you, &lt;Ada&gt;\.[\s\S]*<\/main>/);
  });
});
