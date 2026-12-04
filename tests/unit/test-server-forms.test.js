// @ts-nocheck -- node:http address() union
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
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
  it('leaves other paths to the static server', async () => {
    assert.equal((await fetch(`${base}/docs/`)).status, 404);
  });
});
