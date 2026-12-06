// @ts-nocheck -- node:http address() union
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { handleFormRoute } from '../../scripts/test-server-forms.mjs';

let server; let base;
before(async () => {
  server = createServer((req, res) => {
    if (!handleFormRoute(req, res)) { res.writeHead(404); res.end('static'); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

const post = (path, init = {}) => fetch(`${base}${path}`, { method: 'POST', body: 'a=1', ...init });

describe('test server form routes', () => {
  it('answers ok to any method', async () => {
    for (const method of ['GET', 'POST', 'PUT']) {
      const res = await fetch(`${base}/__form/ok`, { method, body: method === 'GET' ? undefined : 'a=1' });
      assert.equal(res.status, 200);
      assert.equal(await res.text(), 'ok');
    }
  });
  it('redirects with 303 to the landing page', async () => {
    const res = await post('/__form/redirect', { redirect: 'manual' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/__form/landed');
    assert.match(await (await fetch(`${base}/__form/landed`)).text(), /<h1 id="landed">Landed<\/h1>/);
  });
  it('redirects where it is told to, with the status it is told to use', async () => {
    const res = await post('/__form/redirect?to=error&status=307', { redirect: 'manual' });
    assert.equal(res.status, 307);
    assert.equal(res.headers.get('location'), '/__form/error');
    const path = await post('/__form/redirect?to=%2F__form%2Fback%3Fkey%3Dk', { redirect: 'manual' });
    assert.equal(path.headers.get('location'), '/__form/back?key=k');
  });
  it('never redirects to another site', async () => {
    for (const to of ['%2F%2Fevil.test', 'https%3A%2F%2Fevil.test', '%2F%5Cevil.test']) {
      const res = await post(`/__form/redirect?to=${to}`, { redirect: 'manual' });
      assert.equal(res.headers.get('location'), '/__form/landed', to);
    }
  });
  it('serves a page whose form redirects back to that page', async () => {
    const res = await fetch(`${base}/__form/back?key=draft-1`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/html/);
    const html = await res.text();
    assert.match(html, /data-autosave="draft-1"/);
    assert.match(html, /action="\/__form\/redirect\?to=%2F__form%2Fback%3Fkey%3Ddraft-1"/);
    assert.match(html, /<form id="f" /);
  });
  it('the page\'s form has no id when the address says id=, and the redirect leads back to that same address', async () => {
    const html = await (await fetch(`${base}/__form/back?key=draft-2&id=`)).text();
    assert.doesNotMatch(html, /<form[^>]*\sid=/);
    assert.match(html, /action="\/__form\/redirect\?to=%2F__form%2Fback%3Fkey%3Ddraft-2%26id%3D"/);
  });
  it('answers 422 with a field error map', async () => {
    const res = await post('/__form/invalid');
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys((await res.json()).errors), ['email', 'code', 'plan', 'token', '_form']);
  });
  it('answers 500', async () => {
    assert.equal((await post('/__form/error')).status, 500);
  });
  it('delays slow by the ms parameter', async () => {
    const start = Date.now();
    await post('/__form/slow?ms=150');
    assert.ok(Date.now() - start >= 140);
  });
  it('never answers hang', async () => {
    const outcome = await post('/__form/hang', { signal: AbortSignal.timeout(300) }).then(() => 'answered', () => 'gave up');
    assert.equal(outcome, 'gave up');
  });
  it('stall answers with its headers and a few bytes, then nothing', async () => {
    const res = await post('/__form/stall');
    assert.deepEqual([res.status, res.headers.get('content-type')], [200, 'text/html; charset=utf-8']);
    const reader = res.body.getReader();
    assert.equal(new TextDecoder().decode((await reader.read()).value), '<!doctype html>');
    const next = await Promise.race([
      reader.read().then(() => 'more'),
      new Promise((resolve) => { setTimeout(() => resolve('nothing'), 300); }),
    ]);
    assert.equal(next, 'nothing');
    await reader.cancel();
  });
  it('leaves other paths to the static server', async () => {
    assert.equal((await fetch(`${base}/docs/`)).status, 404);
  });
});

describe('test server contract routes', () => {
  const FORM = { 'content-type': 'application/x-www-form-urlencoded' };
  /**
   * A urlencoded POST as a browser sends it when it navigates. fetch() sets
   * Sec-Fetch-Mode itself, so this one is written with node:http.
   */
  const navigate = (path, body = 'a=1') => new Promise((resolve, reject) => {
    const req = request(`${base}${path}`, {
      method: 'POST',
      headers: { ...FORM, 'sec-fetch-mode': 'navigate', accept: 'text/html,application/xhtml+xml' },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(body);
  });
  const FETCH_HTML = { 'sec-fetch-mode': 'cors', accept: 'text/html, application/problem+json;q=0.9, application/json;q=0.8' };
  const JSON_ONLY = { accept: 'application/json, application/problem+json' };
  const received = async (id) => {
    const res = await fetch(`${base}/__form/contract/received?case=${id}`);
    return res.status === 200 ? res.json() : res.status;
  };

  it('answer returns the status, type, body and headers its query names', async () => {
    const res = await post('/__form/answer?status=429&type=application%2Fjson&body=%7B%22a%22%3A1%7D&h.retry-after=2');
    assert.deepEqual(
      [res.status, res.headers.get('content-type'), res.headers.get('retry-after'), await res.text()],
      [429, 'application/json', '2', '{"a":1}'],
    );
  });

  it('answer is 200, text/plain and empty when the query names nothing', async () => {
    const res = await fetch(`${base}/__form/answer`);
    assert.deepEqual([res.status, res.headers.get('content-type'), await res.text()], [200, 'text/plain', '']);
  });

  it('answer can send a status that has no body', async () => {
    const res = await post('/__form/answer?status=204&h.location=%2F__form%2Flanded');
    assert.deepEqual([res.status, res.headers.get('location'), await res.text()], [204, '/__form/landed', '']);
  });

  it('echo remembers what a urlencoded POST said, and received gives it back', async () => {
    const res = await post('/__form/contract/echo?case=u1', { headers: { ...FORM, ...JSON_ONLY, 'X-CSRF-Token': 'tok' } });
    assert.equal(res.status, 200);
    const record = await received('u1');
    assert.deepEqual([record.method, record.encoding, record.data], ['POST', 'urlencoded', { a: '1' }]);
    assert.equal(record.headers['x-csrf-token'], 'tok');
    assert.deepEqual(await res.json(), record);
  });

  it('echo applies _method, and takes the case from a field when the query has none', async () => {
    await post('/__form/contract/echo', { body: 'case=u2&_method=delete&id=7', headers: { ...FORM, ...JSON_ONLY } });
    const record = await received('u2');
    assert.deepEqual([record.method, record.data], ['DELETE', { case: 'u2', id: '7' }]);
    // What was on the wire is kept too, so a test can tell a real DELETE from a POST that asks for one.
    assert.equal(record.sent, 'POST');
    await fetch(`${base}/__form/contract/echo?case=u2b&id=7`, { method: 'DELETE', headers: JSON_ONLY });
    assert.deepEqual([(await received('u2b')).method, (await received('u2b')).sent], ['DELETE', 'DELETE']);
  });

  it('echo reads a query, JSON and a file', async () => {
    await fetch(`${base}/__form/contract/echo?case=u3&q=hello`, { headers: JSON_ONLY });
    assert.deepEqual([(await received('u3')).method, (await received('u3')).data], ['GET', { case: 'u3', q: 'hello' }]);

    await post('/__form/contract/echo?case=u4', { body: '{"items":[{"qty":2}],"gift":false}', headers: { 'content-type': 'application/json', ...JSON_ONLY } });
    assert.deepEqual([(await received('u4')).encoding, (await received('u4')).data], ['json', { items: [{ qty: 2 }], gift: false }]);

    const data = new FormData();
    data.append('title', 'T');
    data.append('doc', new File(['hi'], 'note.txt', { type: 'text/plain' }));
    await post('/__form/contract/echo?case=u5', { body: data, headers: JSON_ONLY });
    assert.deepEqual([(await received('u5')).encoding, (await received('u5')).data], ['multipart', { title: 'T', doc: { file: 'note.txt' } }]);
  });

  it('echo answers a client that accepts HTML as a server does after a write', async () => {
    const navigation = await navigate('/__form/contract/echo?case=u6');
    assert.deepEqual([navigation.status, navigation.headers.location], [303, '/__form/landed']);
    const fetched = await post('/__form/contract/echo?case=u7', { headers: { ...FORM, ...FETCH_HTML }, redirect: 'manual' });
    assert.deepEqual([fetched.status, fetched.headers.get('location')], [204, '/__form/landed']);
    assert.deepEqual((await received('u7')).data, { a: '1' });
  });

  it('received is 404 for a case nobody sent', async () => {
    const res = await fetch(`${base}/__form/contract/received?case=never-sent`);
    assert.deepEqual([res.status, await res.text()], [404, 'Nothing was received for case never-sent']);
  });

  it('invalid remembers, then answers 422 with two field errors', async () => {
    const res = await post('/__form/contract/invalid?case=u8', { headers: { ...FORM, ...FETCH_HTML } });
    assert.deepEqual([res.status, res.headers.get('content-type')], [422, 'application/problem+json']);
    const problem = await res.json();
    assert.equal(problem.detail, 'Not saved.');
    assert.deepEqual(problem.errors, [
      { detail: 'Enter your name.', pointer: '#/name' },
      { detail: 'Enter an email address like name@example.com.', pointer: '#/customer/email' },
    ]);
    assert.deepEqual((await received('u8')).data, { a: '1' });

    const page = await navigate('/__form/contract/invalid?case=u9');
    assert.deepEqual([page.status, page.headers['content-type']], [422, 'text/html; charset=utf-8']);
    assert.match(page.text, /Enter an email address like name@example\.com\./);
  });

  it('form is a page with the profile form in its main', async () => {
    const res = await fetch(`${base}/__form/contract/form`);
    assert.deepEqual([res.status, res.headers.get('content-type')], [200, 'text/html; charset=utf-8']);
    const html = await res.text();
    assert.match(html, /<main>[\s\S]*<form id="profile" action="\/__form\/contract\/rerender" method="post" enctype="multipart\/form-data" data-validate data-submit="fetch">[\s\S]*<\/form>[\s\S]*<\/main>/);
    assert.match(html, /<section data-form-summary role="alert" tabindex="-1" hidden>/);
    for (const control of ['name="name"', 'name="customer[email]"', 'name="doc" type="file"', 'id="go"']) assert.ok(html.includes(control), control);
    assert.doesNotMatch(html, /\brequired\b|data-invalid|aria-invalid/);
  });

  it('rerender with no name answers 422 with the form again, its message and the values sent', async () => {
    const res = await post('/__form/contract/rerender', { body: 'name=&customer%5Bemail%5D=%22ada%22%40example.com', headers: { ...FORM, accept: 'text/html' } });
    assert.deepEqual([res.status, res.headers.get('content-type')], [422, 'text/html; charset=utf-8']);
    const html = await res.text();
    assert.match(html, /<form id="profile" /);
    assert.match(html, /<form-field data-invalid>\s*<label for="name">/);
    assert.match(html, /<input id="name" name="name" value="" aria-invalid="true" aria-describedby="name-error">/);
    assert.match(html, /<output id="name-error" class="error" for="name" aria-live="polite">Enter your name\.<\/output>/);
    assert.match(html, /<section data-form-summary role="alert" tabindex="-1">\s*<h2 data-summary-heading>Please fix 1 error:<\/h2>\s*<ul data-summary-list><li><a href="#name">Name: Enter your name\.<\/a><\/li><\/ul>/);
    assert.ok(html.includes('name="customer[email]" type="email" value="&quot;ada&quot;@example.com"'), 'the value sent, escaped');
  });

  it('rerender with no name answers a client that takes no HTML with problem JSON', async () => {
    const res = await post('/__form/contract/rerender', { body: 'name=', headers: { ...FORM, ...JSON_ONLY } });
    assert.deepEqual([res.status, res.headers.get('content-type')], [422, 'application/problem+json']);
    assert.deepEqual((await res.json()).errors, [{ detail: 'Enter your name.', pointer: '#/name' }]);
  });

  it('rerender with a name answers as a server does after a write, for multipart too', async () => {
    const urlencoded = await navigate('/__form/contract/rerender', 'name=Ada');
    assert.deepEqual([urlencoded.status, urlencoded.headers.location], [303, '/__form/landed']);
    const data = new FormData();
    data.append('name', 'Ada');
    data.append('doc', new File(['hi'], 'note.txt'));
    const multipart = await post('/__form/contract/rerender', { body: data, headers: FETCH_HTML, redirect: 'manual' });
    assert.deepEqual([multipart.status, multipart.headers.get('location')], [204, '/__form/landed']);
  });

  it('a body that cannot be read is refused, not thrown', async () => {
    const res = await post('/__form/contract/echo?case=u10', { body: '{', headers: { 'content-type': 'application/json', ...JSON_ONLY } });
    assert.deepEqual([res.status, (await res.json()).detail], [400, 'The body is not valid JSON.']);
    assert.equal(await received('u10'), 404);
  });
});
