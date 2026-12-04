// @ts-nocheck -- fake KV/env objects intentionally diverge from Workers types
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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
