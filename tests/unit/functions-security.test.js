// @ts-nocheck -- mock Cloudflare D1/Request/env fixtures intentionally diverge from Workers types
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  onRequest,
  timingSafeEqual,
  normalizePathname,
  classifyRoute,
} from '../../functions/_middleware.js';
import {
  stringifyProps,
  sanitizeTaxon,
  MAX_PROPS_BYTES,
  MAX_PROPS_KEYS,
  MAX_HIT_BODY_BYTES,
  MAX_EVENTS_BODY_BYTES,
  MAX_CLICK_BODY_BYTES,
} from '../../functions/_lib/sanitize.js';
import { onRequestPost as analyticsEventsPost } from '../../functions/api/analytics/events.js';
import { onRequestPost as analyticsClickPost } from '../../functions/api/analytics/click.js';
import { onRequestGet as analyticsStatsGet } from '../../functions/api/analytics/stats.js';
import {
  DEMO_KEY_PATH,
  resolvePrivateKeyPath,
  loadPrivateKey,
  signPage,
} from '../../scripts/sign-pages.js';

// Load hit.js dynamically so tsconfig.tests.json does not traverse into
// unowned functions/_lib/daily-hash.js (which references Cloudflare D1Database).
const { onRequestPost: analyticsHitPost } = await import(
  new URL('../../functions/api/analytics/hit.js', import.meta.url).href
);

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');

function createMockDB({ failMessage = null } = {}) {
  const executed = [];
  const db = {
    executed,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            sql,
            params,
            async run() {
              if (failMessage) throw new Error(failMessage);
              executed.push({ sql, params });
              return { meta: { changes: 1 } };
            },
            async first() {
              if (failMessage) throw new Error(failMessage);
              return { salt: 'test-salt' };
            },
            async all() {
              if (failMessage) throw new Error(failMessage);
              return { results: [] };
            },
          };
        },
      };
    },
    async batch(stmts) {
      if (failMessage) throw new Error(failMessage);
      for (const s of stmts) executed.push({ sql: s.sql, params: s.params });
      return [];
    },
  };
  return db;
}

describe('functions/_middleware.js', () => {
  const okNext = async () => new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

  it('timingSafeEqual matches identical strings and rejects mismatches', async () => {
    assert.equal(await timingSafeEqual('secret-token-123', 'secret-token-123'), true);
    assert.equal(await timingSafeEqual('secret-token-123', 'secret-token-124'), false);
    assert.equal(await timingSafeEqual('short', 'much-longer-token'), false);
    assert.equal(await timingSafeEqual('secret', null), false);
  });

  it('fails closed with 503 on protected analytics routes when no auth secrets are configured', async () => {
    for (const path of ['/api/analytics/stats', '/api/analytics/future-admin', '/api/analytics']) {
      let nextCalled = false;
      const res = await onRequest({
        request: new Request(`https://vb.dev${path}`, { method: 'GET' }),
        env: {},
        next: async () => {
          nextCalled = true;
          return okNext();
        },
      });
      assert.equal(res.status, 503, `expected 503 for ${path}`);
      assert.equal(nextCalled, false, `next() must not run for ${path}`);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    }
  });

  it('fails closed with 503 when Basic Auth is only half-configured', async () => {
    const res = await onRequest({
      request: new Request('https://vb.dev/api/analytics/stats'),
      env: { VB_STATS_USER: 'admin' },
      next: okNext,
    });
    assert.equal(res.status, 503);
  });

  it('rejects missing or invalid credentials with 401 and WWW-Authenticate', async () => {
    const env = { VB_ADMIN_TOKEN: 'top-secret', VB_STATS_USER: 'admin', VB_STATS_PASS: 'p@ss:word' };

    const missing = await onRequest({
      request: new Request('https://vb.dev/api/analytics/stats'),
      env,
      next: okNext,
    });
    assert.equal(missing.status, 401);
    assert.match(missing.headers.get('www-authenticate') || '', /Basic/);
    assert.match(missing.headers.get('www-authenticate') || '', /Bearer/);

    const wrongBearer = await onRequest({
      request: new Request('https://vb.dev/api/analytics/stats', {
        headers: { Authorization: 'Bearer wrong-token' },
      }),
      env,
      next: okNext,
    });
    assert.equal(wrongBearer.status, 401);

    const wrongBasic = await onRequest({
      request: new Request('https://vb.dev/api/analytics/stats', {
        headers: { Authorization: `Basic ${btoa('admin:wrong')}` },
      }),
      env,
      next: okNext,
    });
    assert.equal(wrongBasic.status, 401);
  });

  it('accepts valid Bearer token and sets context.data.authenticated + no-store', async () => {
    const env = { VB_ADMIN_TOKEN: 'my-secret-token' };
    const ctx = {
      request: new Request('https://vb.dev/api/analytics/stats?site=vb-docs', {
        headers: { Authorization: 'Bearer my-secret-token' },
      }),
      env,
      data: {},
      next: okNext,
    };
    const res = await onRequest(ctx);
    assert.equal(res.status, 200);
    assert.equal(ctx.data.authenticated, true);
    assert.equal(ctx.data.authScheme, 'bearer');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('accepts valid HTTP Basic Auth including colons in password', async () => {
    const env = { VB_STATS_USER: 'admin', VB_STATS_PASS: 'pass:with:colons' };
    const ctx = {
      request: new Request('https://vb.dev/api/analytics/stats', {
        headers: { Authorization: `Basic ${btoa('admin:pass:with:colons')}` },
      }),
      env,
      data: {},
      next: okNext,
    };
    const res = await onRequest(ctx);
    assert.equal(res.status, 200);
    assert.equal(ctx.data.authenticated, true);
    assert.equal(ctx.data.authScheme, 'basic');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('allows public write-only analytics ingestion and blocks GET on ingest paths', async () => {
    for (const path of ['/api/analytics/hit', '/api/analytics/events', '/api/analytics/click']) {
      for (const method of ['POST', 'OPTIONS']) {
        const res = await onRequest({
          request: new Request(`https://vb.dev${path}`, { method }),
          env: {},
          next: async () => new Response(null, { status: 204 }),
        });
        assert.equal(res.status, 204, `${method} ${path} should pass through`);
      }

      const getRes = await onRequest({
        request: new Request(`https://vb.dev${path}`, { method: 'GET' }),
        env: {},
        next: okNext,
      });
      assert.equal(getRes.status, 503, `GET ${path} should require auth`);
    }
  });

  it('allows public GET/HEAD/OPTIONS on /api/analytics/popular and blocks writes', async () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const res = await onRequest({
        request: new Request('https://vb.dev/api/analytics/popular', { method }),
        env: {},
        next: okNext,
      });
      assert.equal(res.status, 200, `${method} /api/analytics/popular should pass through`);
    }

    const postRes = await onRequest({
      request: new Request('https://vb.dev/api/analytics/popular', { method: 'POST' }),
      env: {},
      next: okNext,
    });
    assert.equal(postRes.status, 503, 'POST /api/analytics/popular should remain protected');
  });

  it('passes /go/* through to its own guard.js / GO_EMAIL_SECRET handlers with no-store', async () => {
    for (const [method, path, status] of [
      ['POST', '/go/contact', 200],
      ['POST', '/go/email', 401],
      ['GET', '/go/feed', 200],
      ['OPTIONS', '/go/notify/subscribe', 204],
    ]) {
      let nextCalled = false;
      const res = await onRequest({
        request: new Request(`https://vb.dev${path}`, { method }),
        env: {},
        next: async () => {
          nextCalled = true;
          return status === 204
            ? new Response(null, { status: 204 })
            : new Response(JSON.stringify({ handledByGo: true }), {
              status,
              headers: { 'content-type': 'application/json' },
            });
        },
      });
      assert.equal(nextCalled, true, `${method} ${path} must reach its /go/* handler`);
      assert.equal(res.status, status);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    }
  });

  it('blocks path normalization and dot-segment traversal bypass attempts', async () => {
    assert.equal(normalizePathname('/public/%2e%2e/api/analytics/stats'), '/api/analytics/stats');
    assert.equal(normalizePathname('/public/..%2fapi/analytics/stats'), '/api/analytics/stats');
    assert.equal(normalizePathname('/foo/..%5capi/analytics/stats'), '/api/analytics/stats');
    assert.equal(normalizePathname('/api/analytics/hit/%2e%2e/stats'), '/api/analytics/stats');
    assert.equal(normalizePathname('/api/analytics/popular/%2e%2e/stats'), '/api/analytics/stats');
    assert.equal(normalizePathname('/./go/./notify/subscribe/'), '/go/notify/subscribe');
    assert.equal(normalizePathname('/%2e%2e/%2e%2e/api/analytics/stats'), '/api/analytics/stats');
    assert.equal(normalizePathname('/%E0%A4%A'), null);
    assert.equal(classifyRoute('/go/email', 'POST'), 'go_passthrough');

    const env = { VB_ADMIN_TOKEN: 'secret' };
    for (const path of [
      '/api/analytics/stats/',
      '/API/Analytics/Stats',
      '/api/analytics//stats',
      '/api/analytics/%73tats',
      '/public/%2e%2e/api/analytics/stats',
      '/public/..%2fapi/analytics/stats',
      '/foo/..%5capi/analytics/stats',
      '/api/analytics/hit/%2e%2e/stats',
      '/api/analytics/popular/%2e%2e/stats',
      '/%2e%2e/%2e%2e/api/analytics/stats',
    ]) {
      const res = await onRequest({
        request: new Request(`https://vb.dev${path}`, { method: 'GET' }),
        env,
        next: okNext,
      });
      assert.equal(res.status, 401, `${path} must not bypass auth`);
    }

    const malformed = await onRequest({
      request: new Request('https://vb.dev/%E0%A4%A', { method: 'GET' }),
      env,
      next: okNext,
    });
    assert.equal(malformed.status, 400);
  });

  it('passes through static pages without authentication', async () => {
    const staticRes = await onRequest({
      request: new Request('https://vb.dev/docs/quick-start/'),
      env: {},
      next: okNext,
    });
    assert.equal(staticRes.status, 200);
  });
});

describe('functions/api/analytics/stats.js error redaction', () => {
  it('returns generic 500 JSON without leaking raw D1 error messages', async () => {
    const origError = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args.join(' '));
    try {
      const db = createMockDB({ failMessage: 'D1_ERROR: no such table: hits (secret-schema-detail)' });

      const snapshotRes = await analyticsStatsGet({
        request: new Request('https://vb.dev/api/analytics/stats?site=vb-docs&window=24h'),
        env: { DB: db },
      });
      assert.equal(snapshotRes.status, 500);
      assert.equal(snapshotRes.headers.get('cache-control'), 'no-store');
      const snapshotText = await snapshotRes.text();
      assert.ok(!snapshotText.includes('D1_ERROR'));
      assert.ok(!snapshotText.includes('no such table'));
      assert.ok(!snapshotText.includes('secret-schema-detail'));
      assert.deepEqual(JSON.parse(snapshotText), {
        ok: false,
        error: 'Internal analytics query error.',
      });

      const drillRes = await analyticsStatsGet({
        request: new Request('https://vb.dev/api/analytics/stats?site=vb-docs&event=page.view'),
        env: { DB: db },
      });
      assert.equal(drillRes.status, 500);
      const drillText = await drillRes.text();
      assert.ok(!drillText.includes('D1_ERROR'));
      assert.ok(!drillText.includes('no such table'));
      assert.deepEqual(JSON.parse(drillText), {
        ok: false,
        error: 'Internal analytics query error.',
      });

      assert.ok(logged.some((line) => line.includes('secret-schema-detail')));
    } finally {
      console.error = origError;
    }
  });
});

describe('functions/_lib/sanitize.js & analytics ingest hardening', () => {
  it('caps stringifyProps size (4096 bytes), key count (32), nesting depth (2), and cycles', () => {
    // Key cap (32)
    const manyKeys = {};
    for (let i = 0; i < 60; i++) manyKeys[`k${i}`] = i;
    const manyStr = stringifyProps(manyKeys);
    assert.ok(manyStr !== null);
    assert.equal(Object.keys(JSON.parse(manyStr)).length, MAX_PROPS_KEYS);

    // Depth cap (2)
    const deep = { ok: 1, nested: { kept: 'yes', tooDeep: { dropped: true } } };
    const deepStr = stringifyProps(deep);
    assert.ok(deepStr !== null);
    assert.deepEqual(JSON.parse(deepStr), { ok: 1, nested: { kept: 'yes' } });

    // Serialized UTF-8 byte cap (4096)
    const huge = {};
    for (let i = 0; i < 32; i++) huge[`field_${i}`] = 'a'.repeat(500);
    const hugeStr = stringifyProps(huge);
    assert.ok(hugeStr !== null);
    assert.ok(new TextEncoder().encode(hugeStr).byteLength <= MAX_PROPS_BYTES);
    assert.doesNotThrow(() => JSON.parse(hugeStr));

    // Circular reference safety
    const cyclic = { ok: 'yes' };
    cyclic.self = cyclic;
    const cyclicStr = stringifyProps(cyclic);
    assert.ok(cyclicStr !== null);
    assert.deepEqual(JSON.parse(cyclicStr), { ok: 'yes' });
  });

  it('sanitizes taxonomy fields via sanitizeTaxon', () => {
    assert.equal(sanitizeTaxon('  developer\u0000\n '), 'developer');
    assert.equal(sanitizeTaxon('   '), null);
    assert.equal(sanitizeTaxon(123), null);
    assert.equal(sanitizeTaxon('x'.repeat(200))?.length, 128);
  });

  it('enforces body size caps on POST /api/analytics/{hit,events,click}', async () => {
    const db = createMockDB();
    const env = { DB: db };
    const waitUntil = (p) => p;

    const oversizedHit = new Request('https://vb.dev/api/analytics/hit', {
      method: 'POST',
      body: JSON.stringify({ name: 'page.view', path: '/', pad: 'x'.repeat(MAX_HIT_BODY_BYTES) }),
    });
    const hitRes = await analyticsHitPost({ request: oversizedHit, env, waitUntil });
    assert.equal(hitRes.status, 413);
    assert.equal(db.executed.length, 0);

    const oversizedBatch = new Request('https://vb.dev/api/analytics/events', {
      method: 'POST',
      body: JSON.stringify({
        site: 'vb-docs',
        events: [{ name: 'click', pad: 'x'.repeat(MAX_EVENTS_BODY_BYTES) }],
      }),
    });
    const batchRes = await analyticsEventsPost({ request: oversizedBatch, env, waitUntil });
    assert.equal(batchRes.status, 413);
    assert.equal(db.executed.length, 0);

    const oversizedClick = new Request('https://vb.dev/api/analytics/click', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        site: 'vb-docs',
        to: 'https://example.com',
        pad: 'x'.repeat(MAX_CLICK_BODY_BYTES),
      }),
    });
    const clickRes = await analyticsClickPost({ request: oversizedClick, env, waitUntil });
    assert.equal(clickRes.status, 413);
    assert.equal(db.executed.length, 0);
  });
});

describe('_headers security directives', () => {
  it('defines required security headers and /go/* no-store', () => {
    const content = readFileSync(resolve(ROOT, '_headers'), 'utf-8');
    assert.match(content, /^\/go\/\*\n\s+Cache-Control:\s*no-store/m);
    assert.match(content, /X-Content-Type-Options:\s*nosniff/);
    assert.match(content, /X-Frame-Options:\s*SAMEORIGIN/);
    assert.match(content, /Referrer-Policy:\s*strict-origin-when-cross-origin/);
    assert.match(content, /Permissions-Policy:\s*camera=\(\),\s*microphone=\(\),\s*geolocation=\(\)/);
    assert.match(content, /Strict-Transport-Security:\s*max-age=31536000;\s*includeSubDomains/);
    assert.match(content, /Content-Security-Policy(-Report-Only)?:/);
  });
});

describe('scripts/sign-pages.js CI / production signing guard', () => {
  it('refuses demo key fallback when CF_PAGES=1 or CI=true without VB_PRIVATE_KEY_JWK', () => {
    assert.throws(
      () => resolvePrivateKeyPath({ CF_PAGES: '1' }),
      /Refusing to fall back to the committed public demo signing key/i,
    );
    assert.throws(
      () => resolvePrivateKeyPath({ CI: 'true' }),
      /Refusing to fall back to the committed public demo signing key/i,
    );
  });

  it('rejects explicitly pointing VB_PRIVATE_KEY_JWK at demo key in CI unless VB_ALLOW_DEMO_KEY=1', async () => {
    await assert.rejects(
      () => loadPrivateKey({}, { CI: 'true', VB_PRIVATE_KEY_JWK: DEMO_KEY_PATH }),
      /Refusing to sign with a demo key/i,
    );
  });

  it('allows demo fallback in local dev and when VB_ALLOW_DEMO_KEY=1 is set', () => {
    assert.equal(resolvePrivateKeyPath({}), DEMO_KEY_PATH);
    assert.equal(resolvePrivateKeyPath({ CF_PAGES: '1', VB_ALLOW_DEMO_KEY: '1' }), DEMO_KEY_PATH);
    assert.equal(resolvePrivateKeyPath({ CI: 'true', VB_ALLOW_DEMO_KEY: '1' }), DEMO_KEY_PATH);
  });

  it('accepts an inline non-demo JWK JSON string in CF_PAGES=1', async () => {
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify'],
    );
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const inlineJwk = JSON.stringify({ ...jwk, kid: 'cf-prod-2026' });

    assert.equal(resolvePrivateKeyPath({ CF_PAGES: '1', VB_PRIVATE_KEY_JWK: inlineJwk }), null);

    const keyOpts = await loadPrivateKey({}, { CF_PAGES: '1', VB_PRIVATE_KEY_JWK: `  ${inlineJwk}\n` });
    assert.equal(keyOpts.kid, 'cf-prod-2026');
    assert.equal(keyOpts.keyUrl, '/.well-known/content-keys/cf-prod-2026.jwk');
    assert.equal(keyOpts.isDemo, false);
    assert.equal(keyOpts.sourcePath, null);

    const html = '<!doctype html><html lang="en"><head><title>Inline</title></head><body><article data-signable><p>Signed inline</p></article></body></html>';
    const result = await signPage(html, keyOpts);
    assert.equal(result.signed, true);
  });

  it('rejects an inline demo JWK in CF_PAGES=1 unless VB_ALLOW_DEMO_KEY=1', async () => {
    const demoJson = readFileSync(DEMO_KEY_PATH, 'utf-8');

    await assert.rejects(
      () => loadPrivateKey({}, { CF_PAGES: '1', VB_PRIVATE_KEY_JWK: demoJson }),
      /Refusing to sign with a demo key/i,
    );

    const allowed = await loadPrivateKey({}, {
      CF_PAGES: '1',
      VB_ALLOW_DEMO_KEY: '1',
      VB_PRIVATE_KEY_JWK: demoJson,
    });
    assert.equal(allowed.isDemo, true);
    assert.equal(allowed.sourcePath, null);
  });

  it('rejects malformed inline JWK JSON with a clear error', async () => {
    await assert.rejects(
      () => loadPrivateKey({}, { CF_PAGES: '1', VB_PRIVATE_KEY_JWK: '{not-valid-json' }),
      /Invalid inline JWK JSON in VB_PRIVATE_KEY_JWK/i,
    );
  });

  it('preserves lowercase doctype when signing pages via exported signPage', async () => {
    const keyOpts = await loadPrivateKey({}, {});
    const html = '<!doctype html><html lang="en"><head><title>Test</title></head><body><article data-signable><p>Hello</p></article></body></html>';
    const result = await signPage(html, keyOpts);
    assert.equal(result.signed, true);
    assert.ok(result.html.startsWith('<!doctype html>'));
  });

  it('CLI exits non-zero in CF_PAGES/CI without VB_PRIVATE_KEY_JWK and exits 0 in local dev', () => {
    const script = resolve(ROOT, 'scripts/sign-pages.js');
    const missingDist = resolve(ROOT, 'site/dist/__nonexistent_for_test__');

    const ciFail = spawnSync(process.execPath, [script, missingDist], {
      env: { PATH: process.env.PATH, CF_PAGES: '1' },
      encoding: 'utf-8',
    });
    assert.notEqual(ciFail.status, 0);
    assert.match(ciFail.stderr, /VB_PRIVATE_KEY_JWK/);

    const ghCiFail = spawnSync(process.execPath, [script, missingDist], {
      env: { PATH: process.env.PATH, CI: 'true' },
      encoding: 'utf-8',
    });
    assert.notEqual(ghCiFail.status, 0);
    assert.match(ghCiFail.stderr, /VB_PRIVATE_KEY_JWK/);

    const overrideOk = spawnSync(process.execPath, [script, missingDist], {
      env: { PATH: process.env.PATH, CF_PAGES: '1', VB_ALLOW_DEMO_KEY: '1' },
      encoding: 'utf-8',
    });
    assert.equal(overrideOk.status, 0);

    const localOk = spawnSync(process.execPath, [script, missingDist], {
      env: { PATH: process.env.PATH },
      encoding: 'utf-8',
    });
    assert.equal(localOk.status, 0);
  });
});
