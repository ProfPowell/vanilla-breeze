// @ts-nocheck -- fake KV/env objects intentionally diverge from Workers types
/**
 * /go/email — the internal mail sender. It took a recipient from any
 * caller, which made a deployment with a mail key an open relay. Now it
 * needs the server secret, and it never claims a delivery it cannot make.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { sendEmail, queueEmail, isAddress } from '../../functions/_lib/go/email.js';
import * as route from '../../functions/go/email.js';

const SECRET = 'correct-horse-battery-staple';

function fakeEnv(extra = {}) {
  const store = new Map();
  const writes = [];
  return {
    store,
    writes,
    VB_KV: {
      async get(key, type) { const v = store.get(key); return v == null ? null : (type === 'json' ? JSON.parse(v) : v); },
      async put(key, value, options) { writes.push({ key, options }); store.set(key, value); },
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
const AUTH = { authorization: `Bearer ${SECRET}` };

let sent; let logged; let realFetch; let realLog; let realError;
beforeEach(() => {
  sent = [];
  logged = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response('{"id":"provider-1"}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  realLog = console.log;
  realError = console.error;
  console.log = (...args) => logged.push(args.join(' '));
  console.error = (...args) => logged.push(args.join(' '));
});
afterEach(() => {
  globalThis.fetch = realFetch;
  console.log = realLog;
  console.error = realError;
});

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
    ['a wrong secret', { authorization: 'Bearer wrong-horse-battery-staple' }],
    ['another scheme', { authorization: `Basic ${SECRET}` }],
  ]) {
    it(`answers 401 for ${name}`, async () => {
      const env = fakeEnv({ GO_EMAIL_SECRET: SECRET, ...TRANSPORT });
      const res = await sendEmail(post(MESSAGE, headers), env);
      assert.equal(res.status, 401);
      assert.equal(res.headers.get('www-authenticate'), 'Bearer');
      assert.equal(res.headers.get('access-control-allow-origin'), null);
      assert.deepEqual(await res.json(), { error: 'unauthorized', message: 'A server secret is required', status: 401 });
      assert.equal(env.store.size, 0);
      assert.equal(sent.length, 0);
    });
  }

  it('reads nothing before the secret is checked', async () => {
    const request = post(MESSAGE);
    await sendEmail(request, fakeEnv({ GO_EMAIL_SECRET: SECRET, ...TRANSPORT }));
    assert.equal(request.bodyUsed, false);
  });

  it('a secret shorter than 16 characters counts as unset, and says so in the log', async () => {
    const env = fakeEnv({ GO_EMAIL_SECRET: 's3cr3t', ...TRANSPORT });
    const res = await sendEmail(post(MESSAGE, { authorization: 'Bearer s3cr3t' }), env);
    assert.equal(res.status, 401);
    assert.equal(sent.length, 0);
    assert.ok(logged.some((line) => line.includes('GO_EMAIL_SECRET')), 'the operator is told why');
  });

  it('white space around the configured secret is ignored', async () => {
    const env = fakeEnv({ GO_EMAIL_SECRET: ` ${SECRET}\n`, ...TRANSPORT });
    assert.equal((await sendEmail(post(MESSAGE, AUTH), env)).status, 202);
  });
});

describe('POST /go/email with the server secret', () => {
  const env = (extra = {}) => fakeEnv({ GO_EMAIL_SECRET: SECRET, ...TRANSPORT, ...extra });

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

  it('refuses a template that is not registered, with no CORS header', async () => {
    const e = env();
    const res = await sendEmail(post({ ...MESSAGE, template: 'anything-else' }, AUTH), e);
    assert.equal(res.status, 422);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal((await res.json()).error, 'invalid_input');
    assert.equal(e.store.size, 0);
    assert.equal(sent.length, 0);
  });

  for (const [name, to] of [
    ['a list', ['a@example.com']],
    ['an object', { address: 'a@example.com' }],
    ['two lines', 'a@example.com\r\nBcc: b@example.com'],
    ['two addresses', 'a@example.com,b@example.com'],
    ['a display name', 'Ada <a@example.com>'],
    ['empty', ''],
  ]) {
    it(`refuses a recipient that is ${name}`, async () => {
      const res = await sendEmail(post({ ...MESSAGE, to }, AUTH), env());
      assert.equal(res.status, 422);
      assert.equal(sent.length, 0);
    });
  }

  it('answers 400 for a body that is not a JSON object, with no CORS header', async () => {
    const res = await sendEmail(post([MESSAGE], AUTH), env());
    assert.equal(res.status, 400);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });

  it('answers 503 when the KV binding is missing', async () => {
    const res = await sendEmail(post(MESSAGE, AUTH), { GO_EMAIL_SECRET: SECRET, ...TRANSPORT });
    assert.equal(res.status, 503);
  });

  it('answers 503, and stores nothing, when it has no way to deliver', async () => {
    const e = fakeEnv({ GO_EMAIL_SECRET: SECRET });
    const res = await sendEmail(post(MESSAGE, AUTH), e);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, 'service_unavailable');
    assert.equal(e.store.size, 0);
  });
});

describe('queueEmail (server code)', () => {
  it('refuses (503) when no transport is configured and record-only was not asked for', async () => {
    const env = fakeEnv();
    const result = await queueEmail(env, MESSAGE);
    assert.deepEqual({ ok: result.ok, status: result.status, code: result.code }, { ok: false, status: 503, code: 'service_unavailable' });
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  it('records without sending when record-only mode is asked for by name', async () => {
    const env = fakeEnv({ GO_EMAIL_RECORD_ONLY: '1' });
    const result = await queueEmail(env, MESSAGE);
    assert.deepEqual({ ok: result.ok, delivery: result.delivery }, { ok: true, delivery: 'queued' });
    assert.equal(sent.length, 0);
    assert.equal(JSON.parse(env.store.get(`email:${result.id}`)).to, 'reader@example.com');
  });

  it('record-only mode wins over a configured transport', async () => {
    const result = await queueEmail(fakeEnv({ GO_EMAIL_RECORD_ONLY: 'true', ...TRANSPORT }), MESSAGE);
    assert.equal(result.delivery, 'queued');
    assert.equal(sent.length, 0);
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

  it('every audit write carries the 30-day expiry', async () => {
    const env = fakeEnv(TRANSPORT);
    await queueEmail(env, MESSAGE);
    assert.equal(env.writes.length, 2, 'queued, then sent');
    for (const write of env.writes) assert.equal(write.options?.expirationTtl, 60 * 60 * 24 * 30);
  });

  it('a storage fault does not stop the mail', async () => {
    const env = fakeEnv(TRANSPORT);
    env.VB_KV.put = async () => { throw new Error('KV is down'); };
    const result = await queueEmail(env, MESSAGE);
    assert.deepEqual({ ok: result.ok, delivery: result.delivery }, { ok: true, delivery: 'sent' });
    assert.equal(sent.length, 1);
  });

  it('in record-only mode a storage fault is a failure, because the record is the delivery', async () => {
    const env = fakeEnv({ GO_EMAIL_RECORD_ONLY: '1' });
    env.VB_KV.put = async () => { throw new Error('KV is down'); };
    const result = await queueEmail(env, MESSAGE);
    assert.deepEqual({ ok: result.ok, status: result.status }, { ok: false, status: 503 });
  });

  it('data that does not fit the template is the caller\'s error, and nothing is stored or sent', async () => {
    const env = fakeEnv(TRANSPORT);
    const result = await queueEmail(env, { ...MESSAGE, data: { lists: 'weekly' } });
    assert.deepEqual({ ok: result.ok, status: result.status, code: result.code }, { ok: false, status: 422, code: 'invalid_input' });
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });
});

describe('isAddress: one address, and nothing that could make it more', () => {
  for (const good of ['ada@example.com', 'first.last+tag@sub.example.co.uk', "o'brien@example.ie", 'user@münchen.de']) {
    it(`accepts ${good}`, () => assert.equal(isAddress(good), true));
  }
  for (const [name, bad] of [
    ['two addresses', 'a@b.co,root@b.co'],
    ['a second local part', 'a@b.co,root'],
    ['a semicolon list', 'a@b.co;c.d'],
    ['a display name', '"x"<a@b.co>'],
    ['a next-line character', 'a@b.co\u0085Bcc:x'],
    ['a line separator', 'a@b.co x'],
    ['a trailing zero-width space', 'a@b.co​'],
    ['white space', 'a @b.co'],
    ['no dot in the domain', 'ada@localhost'],
    ['more than 254 characters', `${'a'.repeat(250)}@b.co`],
    ['a number', 42],
  ]) {
    it(`refuses ${name}`, () => assert.equal(isAddress(bad), false));
  }
});

describe('the deployed /go/email route', () => {
  it('answers a preflight itself and grants nothing, so no page can call it', () => {
    assert.deepEqual(Object.keys(route).sort(), ['onRequestOptions', 'onRequestPost']);
    const res = route.onRequestOptions({
      request: new Request('https://site.test/go/email', {
        method: 'OPTIONS', headers: { origin: 'https://evil.test', 'access-control-request-method': 'POST' },
      }),
      env: { GO_ALLOWED_ORIGINS: 'https://evil.test' },
    });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(res.headers.get('access-control-allow-methods'), null);
    assert.equal(res.headers.get('access-control-allow-headers'), null);
  });

  it('is closed on a site with no configuration, whatever the request carries', async () => {
    const res = await route.onRequestPost({ request: post(MESSAGE, AUTH), env: {} });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });
});
