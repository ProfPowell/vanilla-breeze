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

    const env = fakeEnv({ CONTACT_TO: 'owner@site.test' });
    const ok = await worker.fetch(new Request('https://site.test/go/contact', {
      method: 'POST', headers: { 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Hi', to: 'victim@example.com' }),
    }), env);
    assert.equal(ok.status, 202);
    assert.equal(JSON.parse([...env.store.values()][0]).to, 'owner@site.test');

    const preflight = await worker.fetch(new Request('https://site.test/go/email', { method: 'OPTIONS', headers: { origin: 'https://evil.test' } }), fakeEnv());
    assert.equal(preflight.headers.get('access-control-allow-origin'), null);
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
 * The mail contract, checked against a starter kit running as a process.
 * @param {string} entry - Server entry, relative to admin/reference-implementations/
 * @param {(state: any) => any[]} emails - Reads the recorded emails from the kit's debug state
 */
function checksMailContract(entry, emails) {
  const body = JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Hi', to: 'victim@example.com' });
  const json = { 'content-type': 'application/json' };

  it('keeps /go/email closed without the secret and open with it', async () => {
    const server = await startServer(entry, { GO_EMAIL_SECRET: 's3cr3t' });
    try {
      const message = JSON.stringify({ to: 'reader@example.com', template: 'newsletter-welcome' });
      assert.equal((await fetch(`${server.base}/go/email`, { method: 'POST', headers: json, body: message })).status, 401);
      const ok = await fetch(`${server.base}/go/email`, { method: 'POST', headers: { ...json, authorization: 'Bearer s3cr3t' }, body: message });
      assert.equal(ok.status, 202);
    } finally { server.stop(); }
  });

  it('sends a contact message to its configured inbox and refuses other sites', async () => {
    const server = await startServer(entry, { CONTACT_TO: 'owner@dev.test', GO_ALLOWED_ORIGINS: 'https://vb.test' });
    try {
      const refused = await fetch(`${server.base}/go/contact`, { method: 'POST', headers: { ...json, origin: 'https://evil.test' }, body });
      assert.equal(refused.status, 403);
      const ok = await fetch(`${server.base}/go/contact`, { method: 'POST', headers: { ...json, origin: 'https://vb.test' }, body });
      assert.equal(ok.status, 202);
      const last = emails(await (await fetch(`${server.base}/go/__debug/state`)).json()).at(-1);
      assert.equal(last.to, 'owner@dev.test');
      assert.equal(last.template, 'contact-form');
    } finally { server.stop(); }
  });
}

describe('development stub', () => {
  checksMailContract('dev-stub/server.mjs', (state) => state.sentEmails);
});

// The Express kit has its own dependencies. CI does not install them, so
// there this is reported as skipped; with them installed it runs.
const expressInstalled = existsSync(join(REF, 'express', 'node_modules', 'express'));
const whyNot = 'its dependencies are not installed: run npm install in admin/reference-implementations/express';

describe('Express reference implementation', { skip: expressInstalled ? false : whyNot }, () => {
  checksMailContract('express/src/index.js', (state) => state.emails);
});
