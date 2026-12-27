/**
 * Unit tests for scripts/setup-cf-secrets.mjs.
 *
 * Run: node --test tests/unit/setup-cf-secrets.test.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONTENT_KEYS_DIR,
  DEFAULT_PROJECT,
  formatHelp,
  parseArgs,
  validateKid,
  generateSigningKeyPair,
  generateToken,
  validateEmail,
  validateOrigins,
} from '../../scripts/setup-cf-secrets.mjs';
import { loadPrivateKey, signPage } from '../../scripts/sign-pages.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT_PATH = resolve(ROOT, 'scripts/setup-cf-secrets.mjs');

describe('setup-cf-secrets: CONTENT_KEYS_DIR', () => {
  it('points to the tracked Cook SSG source directory for /.well-known/content-keys', () => {
    assert.equal(CONTENT_KEYS_DIR, 'site/src/pages/.well-known/content-keys');
    assert.equal(existsSync(resolve(ROOT, CONTENT_KEYS_DIR, 'vb-release-demo.jwk')), true);
  });
});

describe('setup-cf-secrets: generateSigningKeyPair', () => {
  it('generates a production ECDSA P-256 keypair accepted by sign-pages loadPrivateKey under CF_PAGES=1', async () => {
    const { publicJwk, privateJwk } = await generateSigningKeyPair('vb-2026-12');

    assert.equal(publicJwk.kty, 'EC');
    assert.equal(publicJwk.crv, 'P-256');
    assert.equal(publicJwk.kid, 'vb-2026-12');
    assert.equal(publicJwk.use, 'sig');
    assert.equal(publicJwk.alg, 'ES256');
    assert.equal(typeof publicJwk.x, 'string');
    assert.equal(typeof publicJwk.y, 'string');
    assert.equal('d' in publicJwk, false, 'publicJwk MUST NOT include private d field');
    assert.equal(publicJwk.d, undefined);

    assert.equal(privateJwk.kty, 'EC');
    assert.equal(privateJwk.crv, 'P-256');
    assert.equal(privateJwk.kid, 'vb-2026-12');
    assert.equal(privateJwk.use, 'sig');
    assert.equal(privateJwk.alg, 'ES256');
    assert.equal(privateJwk.x, publicJwk.x);
    assert.equal(privateJwk.y, publicJwk.y);
    assert.equal(typeof privateJwk.d, 'string');
    assert.ok(String(privateJwk.d).length > 0);

    const loaded = await loadPrivateKey({}, {
      CF_PAGES: '1',
      VB_PRIVATE_KEY_JWK: JSON.stringify(privateJwk),
    });

    assert.equal(loaded.isDemo, false);
    assert.equal(loaded.kid, 'vb-2026-12');
    assert.equal(loaded.keyUrl, '/.well-known/content-keys/vb-2026-12.jwk');
    assert.equal(loaded.sourcePath, null);

    // End-to-end signPage check with loaded production key
    const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Sign Test</title></head>
<body><article data-signable><h1>Hello</h1><p>World</p></article></body>
</html>`;
    const signed = await signPage(html, loaded);
    assert.equal(signed.signed, true);
    assert.match(signed.html, /data-key-id="vb-2026-12"/);
    assert.match(signed.html, /href="\/\.well-known\/content-keys\/vb-2026-12\.jwk"/);
  });

  it('rejects invalid or path-traversal key IDs', async () => {
    for (const bad of ['', '../evil', 'a/b', 'has space', '..']) {
      assert.equal(validateKid(bad), false);
      await assert.rejects(() => generateSigningKeyPair(bad), /Invalid key ID/);
    }
  });
});

describe('setup-cf-secrets: generateToken', () => {
  it('generates 64 hex characters by default and supports custom byte lengths', () => {
    const tokenA = generateToken();
    const tokenB = generateToken();
    assert.match(tokenA, /^[0-9a-f]{64}$/);
    assert.match(tokenB, /^[0-9a-f]{64}$/);
    assert.notEqual(tokenA, tokenB);

    const short = generateToken(16);
    assert.match(short, /^[0-9a-f]{32}$/);
  });

  it('rejects non-positive or non-integer byte counts', () => {
    assert.throws(() => generateToken(0), RangeError);
    assert.throws(() => generateToken(-4), RangeError);
    assert.throws(() => generateToken(1.5), RangeError);
  });
});

describe('setup-cf-secrets: validateEmail', () => {
  it('accepts valid single bare email addresses', () => {
    assert.equal(validateEmail('ops@vanilla-breeze.com'), true);
    assert.equal(validateEmail('  user+tag@sub.example.co.uk  '), true);
  });

  it('rejects malformed, display-name, multi-address, and control-char inputs', () => {
    for (const bad of [
      '',
      '   ',
      'not-an-email',
      'user@localhost',
      'Admin <admin@example.com>',
      'a@example.com, b@example.com',
      'a@example.com\nBcc: evil@example.com',
      'a\u200b@example.com',
      null,
      undefined,
      42,
    ]) {
      assert.equal(validateEmail(bad), false, `Expected invalid email: ${String(bad)}`);
    }
  });
});

describe('setup-cf-secrets: validateOrigins', () => {
  it('accepts single and comma-separated HTTP(S) origins', () => {
    assert.equal(validateOrigins('https://vanilla-breeze.com'), true);
    assert.equal(validateOrigins('https://vanilla-breeze.com, https://staging.vanilla-breeze.com'), true);
    assert.equal(validateOrigins('http://localhost:8788,https://preview.example.pages.dev'), true);
  });

  it('rejects empty strings, null origins, non-HTTP(S) schemes, and URLs with paths', () => {
    for (const bad of [
      '',
      '   ',
      'null',
      'https://vanilla-breeze.com, null',
      'ftp://example.com',
      'javascript:alert(1)',
      'https://vanilla-breeze.com/',
      'https://vanilla-breeze.com/docs',
      'https://vanilla-breeze.com?foo=bar',
      'https://vanilla-breeze.com,',
      'not-a-url',
      null,
      undefined,
    ]) {
      assert.equal(validateOrigins(bad), false, `Expected invalid origins: ${String(bad)}`);
    }
  });
});

describe('setup-cf-secrets: CLI parsing and --help', () => {
  it('parses flags with defaults', () => {
    assert.deepEqual(parseArgs([]), { dryRun: false, project: DEFAULT_PROJECT, help: false });
    assert.deepEqual(parseArgs(['--dry-run', '--project', 'my-proj']), {
      dryRun: true,
      project: 'my-proj',
      help: false,
    });
    assert.deepEqual(parseArgs(['--project=staging-vb', '--help']), {
      dryRun: false,
      project: 'staging-vb',
      help: true,
    });
    assert.throws(() => parseArgs(['--project']), /Missing value/);
    assert.throws(() => parseArgs(['--bogus']), /Unknown option/);
  });

  it('runs `node scripts/setup-cf-secrets.mjs --help` and prints usage', () => {
    const out = execFileSync(process.execPath, [SCRIPT_PATH, '--help'], { encoding: 'utf8' });
    assert.equal(out.trim(), formatHelp());
    assert.match(out, /--dry-run/);
    assert.match(out, /--project <name>/);
    assert.match(out, /--help/);
  });

  it('completes --dry-run without writing files or logging sensitive secrets', () => {
    const testKid = 'vb-dry-run-test-key';
    const fakeResendKey = 're_test_never_log_this_secret_value';
    const input = [
      'a',
      testKid,
      'g',
      'n',
      'y',
      'g',
      'ops@vanilla-breeze.com',
      fakeResendKey,
      'noreply@vanilla-breeze.com',
      'https://vanilla-breeze.com',
      'n',
    ].join('\n') + '\n';

    const out = execFileSync(process.execPath, [SCRIPT_PATH, '--dry-run', '--project', 'vb-preview'], {
      input,
      encoding: 'utf8',
    });

    assert.match(out, /\[DRY RUN\]/);
    assert.match(out, /VB_PRIVATE_KEY_JWK --project-name=vb-preview/);
    assert.match(out, /site\/src\/pages\/\.well-known\/content-keys\/vb-dry-run-test-key\.jwk/);
    assert.match(out, /VB_ALLOW_DEMO_KEY=1/);
    assert.equal(out.includes(fakeResendKey), false, 'RESEND_API_KEY must never be logged to stdout');
    assert.equal(out.includes('"d":'), false, 'Private JWK d field must never be logged to stdout');
    assert.equal(
      existsSync(resolve(ROOT, CONTENT_KEYS_DIR, `${testKid}.jwk`)),
      false,
      '--dry-run must not write any JWK file to disk',
    );
  });
});
