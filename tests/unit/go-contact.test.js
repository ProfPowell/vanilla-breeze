// @ts-nocheck -- fake KV/env objects intentionally diverge from Workers types
/**
 * POST /go/contact: the public contact endpoint. The recipient comes from
 * the server's configuration (CONTACT_TO) and never from the request, a
 * request from another site is refused, and a body that is not a contact
 * form gets a problem response, never a 500 and never a send.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { submitContact, contactPreflight, validateContact, CONTACT_LIMITS } from '../../functions/_lib/go/contact.js';
import * as route from '../../functions/go/contact.js';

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

let sent; let logged; let realFetch; let realLog; let realError;
beforeEach(() => {
  sent = [];
  logged = [];
  realLog = console.log;
  realError = console.error;
  console.log = (...args) => logged.push(args.join(' '));
  console.error = (...args) => logged.push(args.join(' '));
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response('{"id":"provider-1"}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  console.log = realLog;
  console.error = realError;
});

const VALID = { name: 'Ada Lovelace', email: 'ada@example.com', subject: 'Hello', message: 'A note.' };
const SAME = { 'sec-fetch-site': 'same-origin' };
const post = (body, headers = SAME) => new Request('https://site.test/go/contact', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const configured = (extra = {}) => fakeEnv({ CONTACT_TO: 'owner@site.test', RESEND_API_KEY: 'k', RESEND_FROM: 'noreply@site.test', ...extra });

describe('POST /go/contact', () => {
  it('sends to the configured inbox and ignores a recipient or template in the request', async () => {
    const env = configured();
    const res = await submitContact(post({ ...VALID, to: 'victim@example.com', template: 'newsletter-welcome', data: { x: 1 } }), env);
    assert.equal(res.status, 202);
    const { id, status } = await res.json();
    assert.equal(status, 'queued');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.to, 'owner@site.test');
    assert.match(sent[0].body.text, /^New contact-form submission/);
    const record = JSON.parse(env.store.get(`email:${id}`));
    assert.equal(record.to, 'owner@site.test');
    assert.equal(record.template, 'contact-form');
    assert.deepEqual(record.data, VALID);
  });

  it('is closed (503) until CONTACT_TO is configured, and stores nothing', async () => {
    const env = fakeEnv({ RESEND_API_KEY: 'k', RESEND_FROM: 'noreply@site.test' });
    const res = await submitContact(post(VALID), env);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('content-type'), 'application/problem+json');
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  it('refuses a request from another site (403)', async () => {
    const env = configured();
    const res = await submitContact(post(VALID, { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), env);
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  it('accepts a listed origin and names it in the CORS header', async () => {
    const env = configured({ GO_ALLOWED_ORIGINS: 'https://app.example.com' });
    const res = await submitContact(post(VALID, { 'sec-fetch-site': 'cross-site', origin: 'https://app.example.com' }), env);
    assert.equal(res.status, 202);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://app.example.com');
  });

  it('answers 422 problem JSON listing every invalid field, and sends nothing', async () => {
    const env = configured();
    const res = await submitContact(post({ name: ' ', email: 'not-an-address', subject: 'x'.repeat(201), message: '' }), env);
    assert.equal(res.status, 422);
    assert.equal(res.headers.get('content-type'), 'application/problem+json');
    assert.deepEqual(await res.json(), {
      type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'The message was not sent.',
      errors: [
        { detail: 'Enter your name.', pointer: '#/name' },
        { detail: 'Enter an email address like name@example.com.', pointer: '#/email' },
        { detail: 'Subject must be 200 characters or fewer.', pointer: '#/subject' },
        { detail: 'Enter a message.', pointer: '#/message' },
      ],
    });
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  it('is closed (503) when it has an inbox but no way to deliver, and stores nothing', async () => {
    const env = fakeEnv({ CONTACT_TO: 'owner@site.test' });
    const res = await submitContact(post(VALID), env);
    assert.equal(res.status, 503);
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  it('records without sending when record-only mode is asked for by name', async () => {
    const env = fakeEnv({ CONTACT_TO: 'owner@site.test', GO_EMAIL_RECORD_ONLY: '1' });
    const res = await submitContact(post(VALID), env);
    assert.equal(res.status, 202);
    assert.equal(sent.length, 0);
    assert.equal(env.store.size, 1);
    assert.equal(env.writes[0].options?.expirationTtl, 60 * 60 * 24 * 30);
  });

  it('white space around CONTACT_TO is ignored', async () => {
    const res = await submitContact(post(VALID), configured({ CONTACT_TO: ' owner@site.test\n' }));
    assert.equal(res.status, 202);
    assert.equal(sent[0].body.to, 'owner@site.test');
  });

  it('a CONTACT_TO that is not one address keeps the endpoint closed, and says so in the log', async () => {
    const env = configured({ CONTACT_TO: 'Owner <owner@site.test>' });
    const res = await submitContact(post(VALID), env);
    assert.equal(res.status, 503);
    assert.equal(sent.length, 0);
    assert.ok(logged.some((line) => line.includes('CONTACT_TO')), 'the operator is told why');
  });

  it('every problem response to a listed origin names that origin', async () => {
    const listed = { 'sec-fetch-site': 'cross-site', origin: 'https://app.example.com' };
    const allow = { GO_ALLOWED_ORIGINS: 'https://app.example.com' };
    const cases = [
      [503, post(VALID, listed), fakeEnv(allow)],
      [413, post({ ...VALID, message: 'x'.repeat(CONTACT_LIMITS.body) }, listed), configured(allow)],
      [400, post('[]', listed), configured(allow)],
      [422, post({ ...VALID, name: '' }, listed), configured(allow)],
    ];
    for (const [status, request, env] of cases) {
      const res = await submitContact(request, env);
      assert.equal(res.status, status);
      assert.equal(res.headers.get('access-control-allow-origin'), 'https://app.example.com', `on the ${status}`);
      assert.equal(res.headers.get('vary'), 'Origin');
    }
  });

  it('no response to this origin carries a CORS header', async () => {
    for (const request of [post(VALID), post({ ...VALID, name: '' })]) {
      const res = await submitContact(request, configured());
      assert.equal(res.headers.get('access-control-allow-origin'), null);
    }
  });
});

describe('POST /go/contact with a body that is not a contact form (Review Focus 4)', () => {
  for (const [name, body] of [['not JSON', 'name=Ada'], ['a list', '[]'], ['a string', '"hello"'], ['null', 'null'], ['empty', '']]) {
    it(`answers 400 for a body that is ${name}`, async () => {
      const env = configured();
      const res = await submitContact(post(body), env);
      assert.equal(res.status, 400);
      assert.equal(res.headers.get('content-type'), 'application/problem+json');
      assert.equal(env.store.size, 0);
      assert.equal(sent.length, 0);
    });
  }

  it('answers 422, not 500, when a field is not text', async () => {
    const res = await submitContact(post({ name: { first: 'Ada' }, email: ['ada@example.com'], message: 42 }), configured());
    assert.equal(res.status, 422);
    assert.deepEqual((await res.json()).errors.map((e) => e.pointer), ['#/name', '#/email', '#/message']);
  });

  it('answers 413 for a body over the limit', async () => {
    const res = await submitContact(post({ ...VALID, message: 'x'.repeat(CONTACT_LIMITS.body) }), configured());
    assert.equal(res.status, 413);
    assert.equal(sent.length, 0);
  });

  it('refuses a line break in a single-line field', () => {
    const { errors } = validateContact({ ...VALID, name: 'Ada\r\nBcc: b@example.com', subject: 'Hi\nthere' });
    assert.deepEqual(errors, [
      { detail: 'Name must be a single line.', pointer: '#/name' },
      { detail: 'Subject must be a single line.', pointer: '#/subject' },
    ]);
  });

  it('refuses the Unicode line breaks too', () => {
    for (const breaker of ['\u0085', '\u2028', '\u2029']) {
      const { errors } = validateContact({ ...VALID, name: `Ada${breaker}Bcc: b@example.com` });
      assert.deepEqual(errors, [{ detail: 'Name must be a single line.', pointer: '#/name' }]);
    }
  });

  it('counts characters, not UTF-16 units', () => {
    const face = '\u{1F600}';
    assert.ok(validateContact({ ...VALID, name: face.repeat(200), message: face.repeat(CONTACT_LIMITS.message) }).data);
    assert.deepEqual(validateContact({ ...VALID, name: face.repeat(201) }).errors, [
      { detail: 'Name must be 200 characters or fewer.', pointer: '#/name' },
    ]);
    assert.deepEqual(validateContact({ ...VALID, message: face.repeat(CONTACT_LIMITS.message + 1) }).errors, [
      { detail: 'Message must be 10,000 characters or fewer.', pointer: '#/message' },
    ]);
  });

  it('keeps a message at the limit, trims the single-line fields and defaults the subject', () => {
    const { data } = validateContact({ name: '  Ada  ', email: ' ada@example.com ', message: 'x'.repeat(CONTACT_LIMITS.message) });
    assert.deepEqual({ name: data.name, email: data.email, subject: data.subject, length: data.message.length },
      { name: 'Ada', email: 'ada@example.com', subject: '', length: 10000 });
  });
});

describe('OPTIONS /go/contact', () => {
  const options = (origin) => new Request('https://site.test/go/contact', { method: 'OPTIONS', headers: { origin } });
  it('allows POST from a listed origin only', () => {
    const env = { GO_ALLOWED_ORIGINS: 'https://app.example.com' };
    const ok = contactPreflight(options('https://app.example.com'), env);
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
    assert.equal(contactPreflight(options('https://evil.test'), env).status, 403);
  });
});

describe('the deployed /go/contact route', () => {
  it('exports a POST handler and a preflight handler', () => {
    assert.deepEqual(Object.keys(route).sort(), ['onRequestOptions', 'onRequestPost']);
  });

  it('is closed on a site with no configuration, and still refuses another site first', async () => {
    const closed = await route.onRequestPost({ request: post(VALID), env: {} });
    assert.equal(closed.status, 503);
    const refused = await route.onRequestPost({
      request: post(VALID, { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), env: {},
    });
    assert.equal(refused.status, 403);
  });

  it('answers a preflight from an unlisted origin with no CORS header', () => {
    const res = route.onRequestOptions({
      request: new Request('https://site.test/go/contact', { method: 'OPTIONS', headers: { origin: 'https://evil.test' } }), env: {},
    });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });
});
