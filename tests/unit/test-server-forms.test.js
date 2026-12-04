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
