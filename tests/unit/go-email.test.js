// @ts-nocheck -- fake KV/env objects intentionally diverge from Workers types
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { sendEmail, queueEmail } from '../../functions/_lib/go/email.js';

function fakeEnv(extra = {}) {
  const store = new Map();
  return {
    store,
    VB_KV: {
      async get(key, type) { const v = store.get(key); return v == null ? null : (type === 'json' ? JSON.parse(v) : v); },
      async put(key, value) { store.set(key, value); },
      async delete(key) { store.delete(key); },
    },
    ...extra,
  };
}

const post = (body, headers = {}) => new Request('https://site.test/go/email', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const MESSAGE = { to: 'reader@example.com', template: 'newsletter-welcome', data: { lists: ['release-notes'] } };
const TRANSPORT = { RESEND_API_KEY: 'k', RESEND_FROM: 'noreply@site.test' };

let sent; let realFetch;
beforeEach(() => {
  sent = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response('{"id":"provider-1"}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

describe('POST /go/email is closed without the server secret', () => {
  it('answers 401 when no secret is configured, and stores and sends nothing', async () => {
    const env = fakeEnv(TRANSPORT);
    const res = await sendEmail(post(MESSAGE, { authorization: 'Bearer anything' }), env);
    assert.equal(res.status, 401);
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  for (const [name, headers] of [
    ['no Authorization header', {}],
    ['a wrong secret', { authorization: 'Bearer wrong' }],
    ['another scheme', { authorization: 'Basic czNjcjN0' }],
  ]) {
    it(`answers 401 for ${name}`, async () => {
      const env = fakeEnv({ GO_EMAIL_SECRET: 's3cr3t', ...TRANSPORT });
      const res = await sendEmail(post(MESSAGE, headers), env);
      assert.equal(res.status, 401);
      assert.equal(res.headers.get('www-authenticate'), 'Bearer');
      assert.equal(res.headers.get('access-control-allow-origin'), null);
      assert.deepEqual(await res.json(), { error: 'unauthorized', message: 'A server secret is required', status: 401 });
      assert.equal(env.store.size, 0);
      assert.equal(sent.length, 0);
    });
  }
});

describe('POST /go/email with the server secret', () => {
  const AUTH = { authorization: 'Bearer s3cr3t' };
  const env = () => fakeEnv({ GO_EMAIL_SECRET: 's3cr3t', ...TRANSPORT });

  it('sends through the transport and answers 202 with no CORS header', async () => {
    const e = env();
    const res = await sendEmail(post(MESSAGE, AUTH), e);
    assert.equal(res.status, 202);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const body = await res.json();
    assert.equal(body.status, 'queued');
    assert.match(body.id, /^msg_/);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.to, 'reader@example.com');
    assert.equal(JSON.parse(e.store.get(`email:${body.id}`)).status, 'sent');
  });

  it('refuses a template that is not registered', async () => {
    const e = env();
    const res = await sendEmail(post({ ...MESSAGE, template: 'anything-else' }, AUTH), e);
    assert.equal(res.status, 422);
    assert.equal((await res.json()).error, 'invalid_input');
    assert.equal(e.store.size, 0);
    assert.equal(sent.length, 0);
  });

  for (const [name, to] of [
    ['a list', ['a@example.com']],
    ['an object', { address: 'a@example.com' }],
    ['two lines', 'a@example.com\r\nBcc: b@example.com'],
    ['empty', ''],
  ]) {
    it(`refuses a recipient that is ${name}`, async () => {
      const res = await sendEmail(post({ ...MESSAGE, to }, AUTH), env());
      assert.equal(res.status, 422);
      assert.equal(sent.length, 0);
    });
  }

  it('answers 503 when the KV binding is missing', async () => {
    const res = await sendEmail(post(MESSAGE, AUTH), { GO_EMAIL_SECRET: 's3cr3t' });
    assert.equal(res.status, 503);
  });
});

describe('queueEmail (server code)', () => {
  it('records only when no transport is configured', async () => {
    const env = fakeEnv();
    const result = await queueEmail(env, MESSAGE);
    assert.deepEqual({ ok: result.ok, delivery: result.delivery }, { ok: true, delivery: 'queued' });
    assert.equal(sent.length, 0);
    assert.equal(JSON.parse(env.store.get(`email:${result.id}`)).to, 'reader@example.com');
  });

  it('reports a transport failure as 502 and keeps the record as failed', async () => {
    globalThis.fetch = async () => new Response('{"message":"bad key"}', { status: 401, headers: { 'content-type': 'application/json' } });
    const env = fakeEnv(TRANSPORT);
    const result = await queueEmail(env, MESSAGE);
    assert.deepEqual({ ok: result.ok, status: result.status, code: result.code }, { ok: false, status: 502, code: 'upstream_error' });
    assert.equal(JSON.parse([...env.store.values()][0]).status, 'failed');
  });

  it('reports a transport that cannot be reached as 502, not an exception', async () => {
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    const env = fakeEnv(TRANSPORT);
    const result = await queueEmail(env, MESSAGE);
    assert.deepEqual({ ok: result.ok, status: result.status, code: result.code }, { ok: false, status: 502, code: 'upstream_error' });
    assert.equal(JSON.parse([...env.store.values()][0]).status, 'failed');
  });
});
