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
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const LIVE = join(ROOT, 'functions', '_lib', 'go');
const REF = join(ROOT, 'admin', 'reference-implementations');

const fakeEnv = (extra = {}) => {
  const store = new Map();
  return { store, VB_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } }, ...extra };
};

describe('Cloudflare reference implementation', () => {
  for (const file of ['shared.js', 'guard.js', 'problem.js', 'email.js', 'contact.js']) {
    it(`${file} is the live module, unchanged`, async () => {
      assert.equal(await readFile(join(REF, 'cloudflare', 'src', file), 'utf8'), await readFile(join(LIVE, file), 'utf8'));
    });
  }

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
      for (const path of ['/go/contact', '/go/email']) {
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
