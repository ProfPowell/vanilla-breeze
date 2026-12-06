// @ts-nocheck -- fake KV/env objects intentionally diverge from Workers types
/**
 * The starter kits in admin/reference-implementations/ follow the same
 * mail contract as the live functions: /go/email is closed without the
 * server secret, and /go/contact sends to the configured inbox whatever
 * the request says. The Cloudflare kit uses the live modules unchanged;
 * the development stub is started as a real process.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const LIVE = join(ROOT, 'functions', '_lib', 'go');
const REF = join(ROOT, 'admin', 'reference-implementations');

const fakeEnv = (extra = {}) => {
  const store = new Map();
  const get = async (k, type) => {
    const value = store.get(k) ?? null;
    return value !== null && type === 'json' ? JSON.parse(value) : value;
  };
  return { store, VB_KV: { get, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } }, ...extra };
};

const NAVIGATION = { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate', accept: 'text/html,application/xhtml+xml', 'content-type': 'application/x-www-form-urlencoded' };
const FOREIGN = { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test', 'content-type': 'application/json' };
const CONTACT_FORM = 'name=Ada&email=ada%40example.com&message=Hi&to=victim%40example.com';
const SUBSCRIPTION = JSON.stringify({ email: 'ada@example.com', lists: ['weekly-digest'] });

describe('Cloudflare reference implementation', () => {
  // notify.js is the kit's own: the live one also serves this site's
  // release notes, which no other site wants. Its checks are tested below.
  for (const file of ['shared.js', 'guard.js', 'problem.js', 'email.js', 'contact.js', 'form.js', 'newsletter.js']) {
    it(`${file} is the live module, unchanged`, async () => {
      assert.equal(await readFile(join(REF, 'cloudflare', 'src', file), 'utf8'), await readFile(join(LIVE, file), 'utf8'));
    });
  }

  it('takes a contact form posted without script, and sends it to the configured inbox', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    const env = fakeEnv({ CONTACT_TO: 'owner@site.test', GO_EMAIL_RECORD_ONLY: '1' });
    const page = await worker.fetch(new Request('https://site.test/go/contact', { method: 'POST', headers: NAVIGATION, body: CONTACT_FORM }), env);
    assert.deepEqual([page.status, page.headers.get('content-type')], [200, 'text/html; charset=utf-8']);
    assert.equal(JSON.parse([...env.store.values()][0]).to, 'owner@site.test');
    const sent = await worker.fetch(new Request('https://site.test/go/contact', { method: 'POST', headers: NAVIGATION, body: CONTACT_FORM }), { ...env, CONTACT_DONE_URL: '/thanks/' });
    assert.deepEqual([sent.status, sent.headers.get('location')], [303, '/thanks/']);
  });

  it('[F-Z2] refuses another site on the newsletter and on the notify routes that change something', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    const env = fakeEnv();
    for (const [method, path, body] of [
      ['POST', '/go/newsletter/subscribe', SUBSCRIPTION],
      ['POST', '/go/newsletter/unsubscribe', SUBSCRIPTION],
      ['PATCH', '/go/notify/messages/m1', '{"read":true}'],
      ['POST', '/go/notify/subscribe', '{"url":"https://x.test/","type":"page"}'],
      ['DELETE', '/go/notify/subscribe/s1', undefined],
    ]) {
      const res = await worker.fetch(new Request(`https://site.test${path}`, { method, headers: FOREIGN, body }), env);
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.equal(res.headers.get('access-control-allow-origin'), null, `${method} ${path}`);
    }
    assert.equal(env.store.size, 0);

    // This site's own page may, and the answer is not for every origin.
    const ok = await worker.fetch(new Request('https://site.test/go/newsletter/subscribe', {
      method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', accept: 'application/json' }, body: SUBSCRIPTION }), env);
    assert.deepEqual([ok.status, ok.headers.get('access-control-allow-origin')], [201, null]);
    // The lists anyone may read still say so.
    const list = await worker.fetch(new Request('https://site.test/go/notify/messages', { headers: { origin: 'https://evil.test' } }), env);
    assert.equal(list.headers.get('access-control-allow-origin'), '*');
  });

  it('answers a preflight for those routes to a listed origin only', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    const env = fakeEnv({ GO_ALLOWED_ORIGINS: 'https://app.example.com' });
    const options = (path, origin) => worker.fetch(new Request(`https://site.test${path}`, { method: 'OPTIONS', headers: { origin } }), env);
    for (const [path, methods] of [
      ['/go/newsletter/subscribe', 'POST, OPTIONS'], ['/go/newsletter/unsubscribe', 'POST, OPTIONS'], ['/go/newsletter/preferences', 'GET, OPTIONS'],
      ['/go/notify/messages/m1', 'PATCH, OPTIONS'], ['/go/notify/subscribe', 'GET, POST, OPTIONS'], ['/go/notify/subscribe/s1', 'DELETE, OPTIONS'],
    ]) {
      const ok = await options(path, 'https://app.example.com');
      assert.deepEqual([ok.status, ok.headers.get('access-control-allow-origin'), ok.headers.get('access-control-allow-methods')], [204, 'https://app.example.com', methods], path);
      const no = await options(path, 'https://evil.test');
      assert.deepEqual([no.status, no.headers.get('access-control-allow-origin')], [403, null], path);
    }
    // The list of messages is for every origin, and so is its preflight.
    assert.equal((await options('/go/notify/messages', 'https://evil.test')).headers.get('access-control-allow-origin'), '*');
  });

  it('lists subscriptions for every origin, preflight included, and without the address given with one', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    const env = fakeEnv({ GO_ALLOWED_ORIGINS: 'https://app.example.com' });
    const made = await worker.fetch(new Request('https://site.test/go/notify/subscribe', {
      method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify({ url: '/docs/', type: 'page-watch', notify: ['email'], email: 'ada@example.com' }) }), env);
    assert.equal(made.status, 201);
    const list = await worker.fetch(new Request('https://site.test/go/notify/subscribe', { headers: { origin: 'https://evil.test' } }), env);
    const text = await list.text();
    assert.equal(list.headers.get('access-control-allow-origin'), '*');
    assert.ok(!text.includes('ada@example.com'), text);
    assert.deepEqual(Object.keys(JSON.parse(text).subscriptions[0]).sort(), ['createdAt', 'id', 'notify', 'type', 'url']);

    const asks = (method) => worker.fetch(new Request('https://site.test/go/notify/subscribe', {
      method: 'OPTIONS', headers: { origin: 'https://evil.test', 'access-control-request-method': method } }), env);
    const read = await asks('GET');
    assert.deepEqual([read.status, read.headers.get('access-control-allow-origin'), read.headers.get('access-control-allow-methods')], [204, '*', 'GET, OPTIONS']);
    const write = await asks('POST');
    assert.deepEqual([write.status, write.headers.get('access-control-allow-origin')], [403, null]);
  });

  it('lets a listed origin send Authorization, and the other headers it asks about', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    const env = fakeEnv({ GO_ALLOWED_ORIGINS: 'https://app.example.com' });
    for (const path of ['/go/contact', '/go/newsletter/subscribe', '/go/notify/subscribe', '/go/notify/messages/m1']) {
      const ok = await worker.fetch(new Request(`https://site.test${path}`, { method: 'OPTIONS', headers: {
        origin: 'https://app.example.com', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type, x-csrf-token' } }), env);
      assert.deepEqual([ok.status, ok.headers.get('access-control-allow-headers')], [204, 'Content-Type, Authorization, x-csrf-token'], path);
    }
  });

  it('without storage, what anyone may read answers 503 in the envelope, for every origin', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    for (const path of ['/go/notify/messages', '/go/notify/subscribe', '/go/feed']) {
      const res = await worker.fetch(new Request(`https://site.test${path}`, { headers: { origin: 'https://evil.test' } }), {});
      assert.deepEqual([res.status, res.headers.get('access-control-allow-origin'), (await res.json()).error], [503, '*', 'service_unavailable'], path);
    }
  });

  it('a fault on the list anyone may read is still for every origin, and one on the route beside it is not', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    const faulty = { VB_KV: { get() { throw new Error('internal-detail'); }, put() { throw new Error('internal-detail'); } } };
    const realError = console.error;
    console.error = () => {};
    try {
      const read = await worker.fetch(new Request('https://site.test/go/notify/subscribe', { headers: { origin: 'https://evil.test' } }), faulty);
      assert.deepEqual([read.status, read.headers.get('access-control-allow-origin')], [500, '*']);
      const write = await worker.fetch(new Request('https://site.test/go/notify/subscribe', {
        method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: '{"url":"/x","type":"page"}' }), faulty);
      assert.deepEqual([write.status, write.headers.get('access-control-allow-origin')], [500, null]);
      assert.ok(!(await write.text()).includes('internal-detail'));
    } finally { console.error = realError; }
  });

  it('keeps /go/email closed and routes /go/contact', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    const closed = await worker.fetch(new Request('https://site.test/go/email', {
      method: 'POST', body: '{"to":"a@example.com","template":"contact-form"}',
    }), fakeEnv());
    assert.equal(closed.status, 401);

    const env = fakeEnv({ CONTACT_TO: 'owner@site.test', GO_EMAIL_RECORD_ONLY: '1' });
    const ok = await worker.fetch(new Request('https://site.test/go/contact', {
      method: 'POST', headers: { 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Hi', to: 'victim@example.com' }),
    }), env);
    assert.equal(ok.status, 202);
    assert.equal(JSON.parse([...env.store.values()][0]).to, 'owner@site.test');

    const preflight = await worker.fetch(new Request('https://site.test/go/email', { method: 'OPTIONS', headers: { origin: 'https://evil.test' } }), fakeEnv());
    assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  });

  it('an unexpected fault on a mail route tells other origins nothing', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    const faulty = new Proxy({}, { get() { throw new Error('internal-detail'); } });
    const realError = console.error;
    console.error = () => {};
    try {
      for (const path of ['/go/contact', '/go/email', '/go/newsletter/subscribe', '/go/notify/subscribe']) {
        const res = await worker.fetch(new Request(`https://site.test${path}`, {
          method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, body: '{}',
        }), faulty);
        assert.equal(res.status, 500);
        assert.equal(res.headers.get('access-control-allow-origin'), null);
        assert.ok(!(await res.text()).includes('internal-detail'));
      }
    } finally { console.error = realError; }
  });
});

/**
 * Start a starter kit as a real process on a free port.
 * @param {string} entry - Server entry, relative to admin/reference-implementations/
 * @param {Record<string, string>} [env]
 */
async function startServer(entry, env = {}) {
  const child = spawn(process.execPath, [join(REF, entry)], { env: { ...process.env, PORT: '0', ...env } });
  let out = '';
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`the server did not report a port: ${out}`)), 5000);
      child.stdout.on('data', (chunk) => {
        out += chunk;
        const found = /listening on http:\/\/localhost:(\d+)/.exec(out);
        if (found && found[1] !== '0') { clearTimeout(timer); resolve(Number(found[1])); }
      });
    });
    return { base: `http://localhost:${port}`, stop: () => child.kill() };
  } catch (error) {
    child.kill();
    throw error;
  }
}

/**
 * A request with exactly these headers. fetch() sets Sec-Fetch-Mode itself,
 * so it cannot stand in for a browser that is navigating.
 * @param {string} base
 * @param {string} path
 * @param {{ method?: string, headers?: Record<string, string>, body?: string }} [init]
 * @returns {Promise<{ status: number, headers: Record<string, any>, text: string }>}
 */
function raw(base, path, { method = 'POST', headers = {}, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`${base}${path}`, { method, headers: { ...headers, 'content-length': Buffer.byteLength(body) } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const SECRET = 'correct-horse-battery-staple';

/**
 * The mail contract, checked against a starter kit running as a process.
 * @param {string} entry - Server entry, relative to admin/reference-implementations/
 * @param {(state: any) => any[]} emails - Reads the recorded emails from the kit's debug state
 * @param {Record<string, string>} [base] - Settings the kit needs for these checks
 */
function checksMailContract(entry, emails, base = {}) {
  const body = JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Hi', to: 'victim@example.com' });
  const json = { 'content-type': 'application/json' };
  const message = JSON.stringify({ to: 'reader@example.com', template: 'newsletter-welcome' });

  it('keeps /go/email closed without the secret and open with it', async () => {
    const server = await startServer(entry, { ...base, GO_EMAIL_SECRET: SECRET });
    try {
      assert.equal((await fetch(`${server.base}/go/email`, { method: 'POST', headers: json, body: message })).status, 401);
      const wrong = await fetch(`${server.base}/go/email`, { method: 'POST', headers: { ...json, authorization: 'Bearer wrong-horse-battery-staple' }, body: message });
      assert.equal(wrong.status, 401);
      const ok = await fetch(`${server.base}/go/email`, { method: 'POST', headers: { ...json, authorization: `Bearer ${SECRET}` }, body: message });
      assert.equal(ok.status, 202);
    } finally { server.stop(); }
  });

  it('keeps /go/email closed to everyone while no secret is set', async () => {
    const server = await startServer(entry, base);
    try {
      for (const authorization of [undefined, 'Bearer ', 'Bearer undefined', 'Bearer null', `Bearer ${SECRET}`]) {
        const headers = authorization === undefined ? json : { ...json, authorization };
        const res = await fetch(`${server.base}/go/email`, { method: 'POST', headers, body: message });
        assert.equal(res.status, 401, `Authorization: ${authorization}`);
      }
    } finally { server.stop(); }
  });

  it('reads nothing on /go/email before the secret is checked', async () => {
    const server = await startServer(entry, { ...base, GO_EMAIL_SECRET: SECRET });
    try {
      for (const sent of ['not json', 'x'.repeat(200000)]) {
        const res = await fetch(`${server.base}/go/email`, { method: 'POST', headers: json, body: sent });
        assert.equal(res.status, 401);
      }
    } finally { server.stop(); }
  });

  it('sends a contact message to its configured inbox and refuses other sites', async () => {
    const server = await startServer(entry, { ...base, CONTACT_TO: 'owner@dev.test', GO_ALLOWED_ORIGINS: 'https://vb.test' });
    try {
      const refused = await fetch(`${server.base}/go/contact`, { method: 'POST', headers: { ...json, origin: 'https://evil.test' }, body });
      assert.equal(refused.status, 403);
      const lookalike = await fetch(`${server.base}/go/contact`, { method: 'POST', headers: { ...json, origin: 'https://vb.test.evil.test' }, body });
      assert.equal(lookalike.status, 403);
      const ok = await fetch(`${server.base}/go/contact`, { method: 'POST', headers: { ...json, origin: 'https://vb.test' }, body });
      assert.equal(ok.status, 202);
      assert.equal(ok.headers.get('access-control-allow-origin'), 'https://vb.test');
      const last = emails(await (await fetch(`${server.base}/go/__debug/state`)).json()).at(-1);
      assert.equal(last.to, 'owner@dev.test');
      assert.equal(last.template, 'contact-form');
      assert.deepEqual(Object.keys(last.data).sort(), ['email', 'message', 'name', 'subject']);
    } finally { server.stop(); }
  });

  it('answers a contact body it cannot use with a problem response, never a 500', async () => {
    const server = await startServer(entry, { ...base, CONTACT_TO: 'owner@dev.test' });
    const send = (init) => fetch(`${server.base}/go/contact`, { method: 'POST', headers: json, ...init });
    try {
      for (const [name, init, expected] of [
        ['not JSON', { body: 'name=Ada' }, 400],
        ['a list', { body: '[]' }, 400],
        ['empty', { body: '' }, 400],
        ['invalid fields', { body: '{"name":"","email":"x","message":""}' }, 422],
        ['too large', { body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'x'.repeat(40000) }) }, 413],
        ['too large, with no length declared', {
          body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`{"message":"${'x'.repeat(200000)}"}`)); c.close(); } }),
          duplex: 'half',
        }, 413],
      ]) {
        const res = await send(init);
        assert.equal(res.status, expected, name);
        assert.match(res.headers.get('content-type'), /^application\/problem\+json/, name);
      }
      // A charset or encoding the server may not support: refused or read, never a fault.
      for (const headers of [
        { 'content-type': 'application/json; charset=iso-8859-1' },
        { ...json, 'content-encoding': 'br' },
        { ...json, 'content-encoding': 'gzip' },
      ]) {
        const res = await fetch(`${server.base}/go/contact`, { method: 'POST', headers, body });
        assert.ok(res.status < 500, `${JSON.stringify(headers)} gave ${res.status}`);
        if (res.status >= 400) assert.match(res.headers.get('content-type'), /^application\/problem\+json/);
      }
    } finally { server.stop(); }
  });

  it('takes a contact form posted without script: a page or a redirect, and the configured inbox', async () => {
    const server = await startServer(entry, { ...base, CONTACT_TO: 'owner@dev.test' });
    try {
      const page = await raw(server.base, '/go/contact', { headers: NAVIGATION, body: CONTACT_FORM });
      assert.equal(page.status, 200);
      assert.match(page.headers['content-type'], /^text\/html/);
      assert.match(page.text, /<h1>Message sent<\/h1>/);
      const last = emails(await (await fetch(`${server.base}/go/__debug/state`)).json()).at(-1);
      assert.equal(last.to, 'owner@dev.test');
      const wrong = await raw(server.base, '/go/contact', { headers: NAVIGATION, body: 'name=&email=x' });
      assert.equal(wrong.status, 422);
      assert.match(wrong.text, /Enter your name\./);
      // Posted from a page of this site, the answer links back to it; from anywhere else it names no page.
      const from = (referer) => raw(server.base, '/go/contact', { headers: { ...NAVIGATION, referer }, body: 'name=&email=x' });
      const own = await from(`${server.base}/contact/?a=1&b=<2>`);
      assert.ok(own.text.includes(`<a href="${server.base}/contact/?a=1&amp;b=%3C2%3E">Or open the form again, empty</a>`), own.text);
      for (const referer of ['https://evil.test/contact/', 'not a url']) {
        assert.ok(!(await from(referer)).text.includes('<a '), referer);
      }
      // A script that posts the same form reads problem JSON.
      const script = await raw(server.base, '/go/contact', { headers: { ...NAVIGATION, 'sec-fetch-mode': 'cors', accept: 'text/html, application/problem+json;q=0.9' }, body: 'name=&email=x' });
      assert.equal(script.status, 422);
      assert.match(script.headers['content-type'], /^application\/problem\+json/);
    } finally { server.stop(); }

    const named = await startServer(entry, { ...base, CONTACT_TO: 'owner@dev.test', CONTACT_DONE_URL: '/thanks/' });
    try {
      const sent = await raw(named.base, '/go/contact', { headers: NAVIGATION, body: CONTACT_FORM });
      assert.deepEqual([sent.status, sent.headers.location], [303, '/thanks/']);
    } finally { named.stop(); }

    // A done page named in another script: the message is recorded once, and the browser is sent on.
    const other = await startServer(entry, { ...base, CONTACT_TO: 'owner@dev.test', CONTACT_DONE_URL: '/感謝/', NEWSLETTER_DONE_URL: '/danke/schön' });
    try {
      const before = emails(await (await fetch(`${other.base}/go/__debug/state`)).json()).length;
      const sent = await raw(other.base, '/go/contact', { headers: NAVIGATION, body: CONTACT_FORM });
      assert.deepEqual([sent.status, sent.headers.location], [303, '/%E6%84%9F%E8%AC%9D/']);
      assert.equal(emails(await (await fetch(`${other.base}/go/__debug/state`)).json()).length, before + 1);
      const joined = await raw(other.base, '/go/newsletter/subscribe', { headers: NAVIGATION, body: 'email=ada%40example.com&lists=weekly-digest' });
      assert.deepEqual([joined.status, joined.headers.location], [303, '/danke/sch%C3%B6n']);
    } finally { other.stop(); }
  });

  it('its own confirmation page links back to the page the form was posted from', async () => {
    const server = await startServer(entry, { ...base, CONTACT_TO: 'owner@dev.test' });
    try {
      const own = await raw(server.base, '/go/contact', { headers: { ...NAVIGATION, referer: `${server.base}/contact/` }, body: CONTACT_FORM });
      assert.ok(own.text.includes(`<a href="${server.base}/contact/">Return to the page you were on</a>`), own.text);
      const joined = await raw(server.base, '/go/newsletter/subscribe', { headers: { ...NAVIGATION, referer: 'https://evil.test/news/' }, body: 'email=ada%40example.com&lists=weekly-digest' });
      assert.equal(joined.status, 200);
      assert.ok(!joined.text.includes('<a '), joined.text);
    } finally { server.stop(); }
  });

  it('takes a POST as a POST only: one that asks to be read as another method changes nothing', async () => {
    const server = await startServer(entry, { ...base, CONTACT_TO: 'owner@dev.test' });
    const own = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' };
    try {
      const before = emails(await (await fetch(`${server.base}/go/__debug/state`)).json()).length;
      for (const [path, body] of [
        ['/go/contact', `${CONTACT_FORM}&_method=delete`],
        ['/go/newsletter/subscribe', 'email=ada%40example.com&lists=weekly-digest&_method=put'],
        ['/go/newsletter/unsubscribe', 'email=ada%40example.com&lists=weekly-digest&_method=delete'],
      ]) {
        const res = await raw(server.base, path, { headers: own, body });
        assert.deepEqual([res.status, res.headers.allow], [405, 'POST'], path);
        assert.match(res.headers['content-type'], /^application\/problem\+json/, path);
      }
      assert.equal(emails(await (await fetch(`${server.base}/go/__debug/state`)).json()).length, before);
      const read = await raw(server.base, '/go/newsletter/preferences?email=ada@example.com', { method: 'GET', headers: { 'sec-fetch-site': 'same-origin' } });
      assert.deepEqual(JSON.parse(read.text).subscriptions, []);
    } finally { server.stop(); }
  });

  it('lets a listed origin send Authorization, and the other headers it asks about', async () => {
    const server = await startServer(entry, { ...base, GO_ALLOWED_ORIGINS: 'https://vb.test' });
    const asks = (path, origin, method) => raw(server.base, path, { method: 'OPTIONS', headers: {
      origin, 'access-control-request-method': method, 'access-control-request-headers': 'authorization, content-type, x-csrf-token' } });
    try {
      for (const [path, method] of [['/go/contact', 'POST'], ['/go/newsletter/subscribe', 'POST'], ['/go/notify/subscribe', 'POST'], ['/go/notify/messages/m1', 'PATCH']]) {
        const ok = await asks(path, 'https://vb.test', method);
        assert.deepEqual([ok.status, ok.headers['access-control-allow-origin'], ok.headers['access-control-allow-headers']],
          [204, 'https://vb.test', 'Content-Type, Authorization, x-csrf-token'], path);
        const no = await asks(path, 'https://evil.test', method);
        assert.deepEqual([no.status, no.headers['access-control-allow-headers']], [403, undefined], path);
      }
    } finally { server.stop(); }
  });

  it('[F-Z2] refuses another site on the newsletter and on the notify routes that change something', async () => {
    const server = await startServer(entry, base);
    const own = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', accept: 'application/json' };
    try {
      for (const [method, path, body] of [
        ['POST', '/go/newsletter/subscribe', SUBSCRIPTION],
        ['POST', '/go/newsletter/unsubscribe', SUBSCRIPTION],
        ['PATCH', '/go/notify/messages/m1', '{"read":true}'],
        ['POST', '/go/notify/subscribe', '{"url":"https://x.test/","type":"page"}'],
        ['DELETE', '/go/notify/subscribe/s1', ''],
      ]) {
        const refused = await raw(server.base, path, { method, headers: FOREIGN, body });
        assert.equal(refused.status, 403, `${method} ${path}`);
        assert.equal(refused.headers['access-control-allow-origin'], undefined, `${method} ${path}`);
      }
      const ok = await raw(server.base, '/go/newsletter/subscribe', { headers: own, body: SUBSCRIPTION });
      assert.equal(ok.status, 201);
      assert.equal(ok.headers['access-control-allow-origin'], undefined);
      assert.deepEqual(JSON.parse(ok.text), { status: 'subscribed', lists: ['weekly-digest'] });
    } finally { server.stop(); }
  });

  it('takes a newsletter form posted without script, and says what is wrong with one as a problem', async () => {
    const server = await startServer(entry, base);
    try {
      const form = await raw(server.base, '/go/newsletter/subscribe', { headers: NAVIGATION, body: 'email=ada%40example.com&lists=release-notes&lists=weekly-digest' });
      assert.equal(form.status, 200);
      assert.match(form.text, /<h1>You are subscribed<\/h1>/);
      const bad = await raw(server.base, '/go/newsletter/subscribe', {
        headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', accept: 'application/json' }, body: '{"email":"nope"}' });
      assert.equal(bad.status, 422);
      assert.match(bad.headers['content-type'], /^application\/problem\+json/);
      assert.deepEqual(JSON.parse(bad.text).errors.map((e) => e.pointer), ['#/email', '#/lists']);
      const read = await raw(server.base, '/go/newsletter/preferences?email=ada@example.com', { method: 'GET', headers: { origin: 'https://evil.test' } });
      assert.deepEqual(JSON.parse(read.text).subscriptions.sort(), ['release-notes', 'weekly-digest']);
      assert.equal(read.headers['access-control-allow-origin'], undefined);
    } finally { server.stop(); }
  });

  it('lists subscriptions for every origin, preflight included, and without the address given with one', async () => {
    const server = await startServer(entry, base);
    const own = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', accept: 'application/json' };
    try {
      const made = await raw(server.base, '/go/notify/subscribe', { headers: own, body: JSON.stringify({ url: '/docs/', type: 'page-watch', notify: ['email'], email: 'ada@example.com' }) });
      assert.equal(made.status, 201);
      const list = await raw(server.base, '/go/notify/subscribe', { method: 'GET', headers: { origin: 'https://evil.test' } });
      assert.equal(list.headers['access-control-allow-origin'], '*');
      assert.ok(!list.text.includes('ada@example.com'), list.text);
      assert.deepEqual(Object.keys(JSON.parse(list.text).subscriptions.at(-1)).sort(), ['createdAt', 'id', 'notify', 'type', 'url']);

      const asks = (method) => raw(server.base, '/go/notify/subscribe', { method: 'OPTIONS', headers: { origin: 'https://evil.test', 'access-control-request-method': method } });
      const read = await asks('GET');
      assert.deepEqual([read.status, read.headers['access-control-allow-origin']], [204, '*']);
      const write = await asks('POST');
      assert.deepEqual([write.status, write.headers['access-control-allow-origin']], [403, undefined]);
    } finally { server.stop(); }
  });

  it('does not offer its debug state to pages on other origins', async () => {
    const server = await startServer(entry, base);
    try {
      const res = await fetch(`${server.base}/go/__debug/state`, { headers: { origin: 'https://evil.test' } });
      assert.equal(res.headers.get('access-control-allow-origin'), null);
    } finally { server.stop(); }
  });
}

describe('development stub', () => {
  checksMailContract('dev-stub/server.mjs', (state) => state.sentEmails);

  it('falls back to its development inbox when CONTACT_TO is empty', async () => {
    const server = await startServer('dev-stub/server.mjs', { CONTACT_TO: '' });
    try {
      const res = await fetch(`${server.base}/go/contact`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Hi' }),
      });
      assert.equal(res.status, 202);
      const state = await (await fetch(`${server.base}/go/__debug/state`)).json();
      assert.equal(state.sentEmails.at(-1).to, 'dev-inbox@example.test');
    } finally { server.stop(); }
  });
});

describe('Express reference implementation: the form helper', () => {
  // Written on the Fetch API, so the kit uses the library's own file.
  for (const file of ['form.js', 'problem.js']) {
    it(`${file} is the live module, unchanged`, async () => {
      assert.equal(await readFile(join(REF, 'express', 'src', file), 'utf8'), await readFile(join(LIVE, file), 'utf8'));
    });
  }
});

// The Express kit has its own dependencies. Where they are not installed
// this is reported as skipped; CI installs them.
const expressInstalled = existsSync(join(REF, 'express', 'node_modules', 'express'));
const whyNot = 'its dependencies are not installed: run npm install in admin/reference-implementations/express';

describe('Express reference implementation', { skip: expressInstalled ? false : whyNot }, () => {
  // Record-only and the debug route are off unless asked for by name.
  const DEV = { GO_EMAIL_RECORD_ONLY: '1', GO_DEBUG: '1' };
  checksMailContract('express/src/index.js', (state) => state.emails, DEV);

  it('is closed for contact (503) when it has an inbox but no way to deliver', async () => {
    const server = await startServer('express/src/index.js', { CONTACT_TO: 'owner@dev.test' });
    try {
      const res = await fetch(`${server.base}/go/contact`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Hi' }),
      });
      assert.equal(res.status, 503);
    } finally { server.stop(); }
  });

  it('has no debug route unless GO_DEBUG is set', async () => {
    const server = await startServer('express/src/index.js', {});
    try {
      assert.equal((await fetch(`${server.base}/go/__debug/state`)).status, 404);
    } finally { server.stop(); }
  });
});
