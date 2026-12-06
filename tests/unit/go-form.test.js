// @ts-nocheck -- request fakes
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readForm, toStructure, isNavigation, acceptsHtml, seeOther, invalid, refuse, page, donePath, sameOriginReferer } from '../../functions/_lib/go/form.js';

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
    // A body that does not say it is JSON is still read as JSON (a script that
    // posts JSON as text/plain is common). When it is not, the answer names
    // both things it could have been: the sender may have meant a form.
    for (const [body, type] of [['<a/>', 'text/xml'], ['name=Ada\r\n', 'text/plain'], ['name=Ada', undefined]]) {
      const request = new Request(URL_, { method: 'POST', body: new TextEncoder().encode(body), headers: type ? { 'content-type': type } : {} });
      assert.deepEqual(await readForm(request), { ok: false, status: 400, detail: 'The body is neither a form nor valid JSON.' }, String(type));
    }
    assert.deepEqual(await readForm(post('{', 'application/problem+json')), { ok: false, status: 400, detail: 'The body is not valid JSON.' });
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

  it('[F-N3 F-N4] a name over a limit is one key, and no name reaches a prototype', async () => {
    const deep = `a${'[b]'.repeat(40)}`;
    const read = await readForm(post(`a%5B999999999%5D=x&__proto__%5Bpolluted%5D=yes&${encodeURIComponent(deep)}=z`, FORM));
    assert.equal(read.data['a[999999999]'], 'x');
    assert.equal(read.data[deep], 'z');
    assert.equal({}.polluted, undefined);
  });

  it('[F-N3] field names cannot make it build far more than was sent', async () => {
    // Each k<i>[999]=x is nine bytes of name for a list of a thousand places.
    const sparse = (count, levels = 1) => Array.from({ length: count }, (_, i) => `k${i}${'%5B999%5D'.repeat(levels)}=x`).join('&');
    const refused = { ok: false, status: 400, detail: 'The field names leave too many gaps in their lists.' };
    assert.deepEqual(await readForm(post(sparse(900), FORM)), refused);
    assert.deepEqual(await readForm(post(sparse(3, 7), FORM)), refused);
    assert.deepEqual(await readForm(new Request(`${URL_}?${sparse(900)}`)), refused);
    const data = new FormData();
    for (let i = 0; i < 900; i += 1) data.append(`k${i}[999]`, 'x');
    assert.deepEqual(await readForm(new Request(URL_, { method: 'POST', body: data })), refused);

    // A few gaps are a form's own business, and what is built stays small.
    const read = await readForm(post(sparse(10), FORM));
    assert.equal(read.ok, true);
    assert.equal(read.data.k9.length, 1000);
    assert.ok(JSON.stringify(read.data).length < 60000);
    // The budget is per request: the next one starts afresh.
    assert.equal((await readForm(post(sparse(10), FORM))).ok, true);
    assert.throws(() => toStructure(Array.from({ length: 900 }, (_, i) => [`k${i}[999]`, 'x'])), RangeError);
  });

  it('[F-Z1] a form with more fields than the limit is refused before anything is built', async () => {
    const fields = (count) => Array.from({ length: count }, (_, i) => `k${i}=x`).join('&');
    assert.deepEqual(await readForm(post(fields(1001), FORM)), { ok: false, status: 413, detail: 'The form has more than 1000 fields.' });
    assert.equal((await readForm(post(fields(1000), FORM))).ok, true);
    assert.deepEqual(await readForm(post('a=1&b=2&c=3', FORM), { maxFields: 2 }), { ok: false, status: 413, detail: 'The form has more than 2 fields.' });
    assert.equal((await readForm(new Request(`${URL_}?a=1&b=2&c=3`), { maxFields: 2 })).status, 413);
    const data = new FormData();
    for (let i = 0; i < 5; i += 1) data.append(`k${i}`, 'x');
    assert.equal((await readForm(new Request(URL_, { method: 'POST', body: data }), { maxFields: 4 })).status, 413);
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

  it('[F-Z3 F-Z4] without Sec-Fetch-Mode, a request that asks for problem JSON is a script, not a navigation', async () => {
    // A browser leaves Sec-Fetch-* out on plain http at a name that is not
    // this machine, and older ones never send it. Fetch mode's Accept says
    // what it is; a navigation's never names JSON.
    const plain = (accept) => new Request(URL_, { method: 'POST', headers: { accept, referer: 'https://site.test/form' } });
    const fetchMode = plain('text/html, application/problem+json;q=0.9, application/json;q=0.8');
    const browser = plain('text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8');
    assert.deepEqual([fetchMode, browser, plain('application/json, application/problem+json'), plain('*/*')].map(isNavigation), [false, true, false, false]);

    assert.equal(seeOther(fetchMode, '/done').status, 204);
    assert.equal(seeOther(browser, '/done').status, 303);
    assert.equal(invalid(fetchMode, { errors }).headers.get('content-type'), 'application/problem+json');
    assert.equal(invalid(browser, { errors }).headers.get('content-type'), 'text/html; charset=utf-8');
    // A handler that renders the form again still answers fetch mode with the page.
    assert.equal(invalid(fetchMode, { errors }, { render: () => '<form id="f"></form>' }).headers.get('content-type'), 'text/html; charset=utf-8');
  });

  it('the generated page does not promise more than Back keeps', async () => {
    const html = await invalid(nav, { errors }).text();
    assert.match(html, /Use your browser&#39;s Back button to return to the form\. It keeps most of what you entered; a password or a chosen file may have to be entered again\./);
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

  it('every sentence of a generated page can be the site\'s own: the title, the way back, the page language', async () => {
    const text = { title: 'Das hat nicht geklappt', back: 'Mit <Zurück> kommen Sie zum Formular.', again: 'Formular neu öffnen', lang: 'de' };
    const wrong = await invalid(nav, { detail: 'Nicht gespeichert.', errors }, { text }).text();
    assert.match(wrong, /<html lang="de">/);
    assert.match(wrong, /<h1>Das hat nicht geklappt<\/h1>/);
    assert.match(wrong, /<p>Mit &lt;Zurück&gt; kommen Sie zum Formular\.<\/p>/);
    assert.match(wrong, />Formular neu öffnen<\/a>/);
    assert.doesNotMatch(wrong, /There is a problem|Back button|open the form again/);

    const refused = await refuse(nav, 503, 'Nicht eingerichtet.', {}, { text }).text();
    assert.match(refused, /<h1>Das hat nicht geklappt<\/h1>[\s\S]*Nicht eingerichtet\./);
    assert.doesNotMatch(refused, /There is a problem|Back button/);

    const made = await page(200, { title: 'Gesendet', back: true, text: { back: 'Zurück zum Formular.', lang: 'de' } }).text();
    assert.match(made, /<html lang="de">[\s\S]*<title>Gesendet<\/title>[\s\S]*Zurück zum Formular\./);
    // Left out, each is the English it was.
    assert.match(await invalid(nav, { errors }).text(), /<html lang="en">[\s\S]*<h1>There is a problem<\/h1>[\s\S]*Back button/);
  });

  it('a page that confirms can link onward, so it is not a dead end', async () => {
    const made = await page(200, { title: 'Message sent', messages: ['Thank you.'], onward: 'https://site.test/contact/?a=1&b=<2>' }).text();
    assert.match(made, /<p><a href="https:\/\/site\.test\/contact\/\?a=1&amp;b=&lt;2&gt;">Return to the page you were on<\/a><\/p>/);
    assert.doesNotMatch(made, /Back button/);
    assert.doesNotMatch(await page(200, { title: 'Message sent', onward: null }).text(), /<a /);
    const own = await page(200, { title: 'Gesendet', onward: '/kontakt/', text: { onward: 'Zurück zur Seite' } }).text();
    assert.match(own, /<a href="\/kontakt\/">Zurück zur Seite<\/a>/);
  });

  it('the page a form was posted from is known only when it is this site\'s own', () => {
    const from = (referer) => sameOriginReferer(new Request(URL_, { method: 'POST', headers: referer === undefined ? {} : { referer } }));
    assert.equal(from('https://site.test/contact/?a=1'), 'https://site.test/contact/?a=1');
    for (const referer of [undefined, 'https://evil.test/contact/', 'http://site.test/contact/', 'https://site.test.evil.test/', 'not an address']) {
      assert.equal(from(referer), null, String(referer));
    }
  });
});

describe('donePath (the page a server names after a write)', () => {
  const nav = new Request(URL_, { method: 'POST', headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html' } });
  /** Run with console.error collected, not printed. */
  const quiet = (run) => {
    const real = console.error;
    const lines = [];
    console.error = (...args) => lines.push(args.join(' '));
    try { return [run(), lines]; } finally { console.error = real; }
  };

  it('writes characters outside ASCII as their UTF-8 escapes, the form a Location header takes', () => {
    for (const [given, sent] of [
      ['/感謝/', '/%E6%84%9F%E8%AC%9D/'],
      ['/danke/schön?von=jürgen#süd', '/danke/sch%C3%B6n?von=j%C3%BCrgen#s%C3%BCd'],
      ['/merci/œuvre', '/merci/%C5%93uvre'],
      ['/ok/😀', '/ok/%F0%9F%98%80'],
    ]) {
      const [path, lines] = quiet(() => donePath(given, 'X_DONE_URL'));
      assert.equal(path, sent);
      assert.deepEqual(lines, []);
      // The text itself could not be a header; this can.
      assert.equal(seeOther(nav, path).headers.get('location'), sent);
    }
  });

  it('leaves an address already written in escapes, and its dots, as they are', () => {
    for (const given of ['/thanks/', '/danke/sch%C3%B6n', '/a/../b?x=%2F&y=1#z', '/100%25/']) {
      assert.deepEqual(quiet(() => donePath(given, 'X_DONE_URL')), [given, []]);
    }
  });

  it('does not use half a character, and tells the operator', () => {
    const [path, lines] = quiet(() => donePath('/a\ud800b', 'X_DONE_URL'));
    assert.equal(path, null);
    assert.equal(lines.filter((line) => line.includes('X_DONE_URL')).length, 1);
  });

  it('never returns an address that leaves the site', () => {
    for (const given of ['//evil.test/x', '/\\evil.test/x', 'https://evil.test/', 'thanks', '/a b', '/a\tb', '/thanks\r\nSet-Cookie: a=b', '/ x', 7, {}]) {
      assert.equal(quiet(() => donePath(given, 'X_DONE_URL'))[0], null, JSON.stringify(given));
    }
  });
});
