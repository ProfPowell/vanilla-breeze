#!/usr/bin/env node
/**
 * sign-pages: Stage-4 reference signer for the meta-tag contract v1.
 *
 * Walks built HTML files, computes the canonical document per
 * admin/specs/canonical-document-v1.md, signs it with ECDSA-P256-SHA256,
 * and injects:
 *   - <meta name="vb:hash"      content="sha256-{base64}">
 *   - <meta name="vb:signature" content="{base64}">
 *   - <meta name="vb:signature-algorithm" content="ECDSA-P256-SHA256">
 *   - <link rel="author-key"    href="{key-url}" data-key-id="{kid}">
 *
 * Usage:
 *   node scripts/sign-pages.js [dist-dir] [options]
 *
 * Options:
 *   --strict          Fail (exit 1) on any signing error. Default: lenient
 *                     (log and continue — Stage 4 starts lenient by design;
 *                     promote to --strict once the kinks are out).
 *   --key-url URL     Public key URL emitted in <link rel="author-key">.
 *                     Default: /.well-known/content-keys/{kid}.jwk
 *   --key-id KID      Override the kid stored in the JWK file.
 *   --quiet           Suppress per-page log lines.
 *   --dry-run         Compute everything but don't write files.
 *
 * Environment:
 *   VB_PRIVATE_KEY_JWK   Inline ECDSA P-256 JWK JSON string (when trimmed value
 *                        starts with `{`) or path to a JWK file with the signing key.
 *                        Default in local dev: scripts/demo-keys/vb-release-demo.private.jwk
 *   VB_ALLOW_DEMO_KEY    Set to `1` to explicitly allow the public demo key
 *                        when `CF_PAGES=1` or `CI=true`.
 *
 * Production / CI guard:
 *   When `CF_PAGES=1` or `CI=true` and `VB_PRIVATE_KEY_JWK` is unset (or supplies
 *   a demo key via path or inline JSON), the signer fails with a non-zero exit
 *   code unless `VB_ALLOW_DEMO_KEY=1` is explicitly set. Local development
 *   continues to fall back to the committed demo key.
 *
 * The signer skips:
 *   - HTML files with no <article data-signable> or other [data-signable]
 *     descendants (canonical content empty -> nothing to sign)
 *   - HTML files that already carry a non-empty vb:signature meta tag
 *     (idempotent re-runs are safe)
 */

import { readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join, relative, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseHTML } from 'linkedom';

import {
  buildCanonicalDocument,
  serializeCanonical,
  canonicalHash,
  canonicalLinkHref
} from '../src/lib/canonicalize.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

export const DEMO_KEY_PATH = resolve(ROOT, 'scripts/demo-keys/vb-release-demo.private.jwk');
const ALGORITHM = 'ECDSA-P256-SHA256';

/* ─────────────────────────────────────────── arg parsing ── */

/**
 * Parse CLI arguments for sign-pages.
 *
 * @param {string[]} argv
 * @returns {{ distDir: string, strict: boolean, keyUrl: string | null, keyId: string | null, quiet: boolean, dryRun: boolean }}
 */
export function parseArgs(argv) {
  const args = {
    distDir: 'site/dist/pages',
    strict: false,
    keyUrl: /** @type {string | null} */ (null),
    keyId: /** @type {string | null} */ (null),
    quiet: false,
    dryRun: false
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--strict') args.strict = true;
    else if (a === '--quiet') args.quiet = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--key-url') args.keyUrl = argv[++i] ?? null;
    else if (a === '--key-id') args.keyId = argv[++i] ?? null;
    else if (a.startsWith('--')) {
      throw new Error(`Unknown option: ${a}`);
    } else {
      positional.push(a);
    }
  }
  if (positional.length) args.distDir = positional[0];
  return args;
}

/* ─────────────────────────────────────────── key loading ── */

/**
 * Detect whether execution is inside Cloudflare Pages or CI.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function isProductionOrCI(env = process.env) {
  return env?.CF_PAGES === '1' || env?.CI === 'true';
}

/**
 * Resolve the private signing JWK file path, failing closed in CI / Cloudflare Pages
 * unless `VB_PRIVATE_KEY_JWK` is set or `VB_ALLOW_DEMO_KEY=1` is explicitly enabled.
 *
 * Returns `null` when `VB_PRIVATE_KEY_JWK` contains an inline JWK JSON string
 * (trimmed value starts with `{`).
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {string | null}
 */
export function resolvePrivateKeyPath(env = process.env) {
  const configured = typeof env?.VB_PRIVATE_KEY_JWK === 'string'
    ? env.VB_PRIVATE_KEY_JWK.trim()
    : '';
  if (configured) {
    if (configured.startsWith('{')) {
      return null;
    }
    return resolve(configured);
  }

  if (isProductionOrCI(env) && env?.VB_ALLOW_DEMO_KEY !== '1') {
    throw new Error(
      `Refusing to fall back to the committed public demo signing key in CI/Cloudflare Pages ` +
      `(CF_PAGES=${env?.CF_PAGES ?? ''}, CI=${env?.CI ?? ''}). ` +
      `Set VB_PRIVATE_KEY_JWK to an inline JWK JSON string or a production JWK file path, ` +
      `or set VB_ALLOW_DEMO_KEY=1 to explicitly allow the demo key.`
    );
  }

  return DEMO_KEY_PATH;
}

/**
 * Load and import the ECDSA P-256 private key for page signing.
 *
 * `VB_PRIVATE_KEY_JWK` may be either an inline JWK JSON string (when its
 * trimmed value starts with `{`) or a filesystem path to a JWK file.
 *
 * @param {{ keyId?: string | null, keyUrl?: string | null }} [args]
 * @param {Record<string, string | undefined>} [env]
 * @returns {Promise<{ key: CryptoKey, kid: string, keyUrl: string, isDemo: boolean, sourcePath: string | null }>}
 */
export async function loadPrivateKey(args = {}, env = process.env) {
  const path = resolvePrivateKeyPath(env);
  /** @type {any} */
  let jwk;
  let sourceLabel;

  if (path === null) {
    const raw = (env?.VB_PRIVATE_KEY_JWK ?? '').trim();
    try {
      jwk = JSON.parse(raw);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid inline JWK JSON in VB_PRIVATE_KEY_JWK: ${msg}`);
    }
    if (!jwk || typeof jwk !== 'object' || Array.isArray(jwk)) {
      throw new Error('Invalid inline JWK JSON in VB_PRIVATE_KEY_JWK: expected a JSON object');
    }
    sourceLabel = 'env:VB_PRIVATE_KEY_JWK';
  } else {
    if (!existsSync(path)) {
      throw new Error(`Private key not found: ${path}`);
    }
    try {
      jwk = JSON.parse(await readFile(path, 'utf-8'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid JWK JSON in ${path}: ${msg}`);
    }
    if (!jwk || typeof jwk !== 'object' || Array.isArray(jwk)) {
      throw new Error(`Invalid JWK JSON in ${path}: expected a JSON object`);
    }
    sourceLabel = relative(ROOT, path);
  }

  const isDemo = Boolean(
    typeof jwk.metadata?.warning === 'string' &&
    jwk.metadata.warning.toLowerCase().includes('demo')
  );

  if (isDemo && isProductionOrCI(env) && env?.VB_ALLOW_DEMO_KEY !== '1') {
    throw new Error(
      `Refusing to sign with a demo key (${sourceLabel}) in CI/Cloudflare Pages. ` +
      `Provide a non-demo key via VB_PRIVATE_KEY_JWK, or set VB_ALLOW_DEMO_KEY=1 to override.`
    );
  }

  const kid = args.keyId || jwk.kid || 'unknown';
  const keyUrl = args.keyUrl || `/.well-known/content-keys/${kid}.jwk`;

  /* Web Crypto importKey rejects a JWK with extras like `metadata`. */
  const { kty, crv, x, y, d, use, key_ops } = jwk;
  const importable = { kty, crv, x, y, d, use: use || 'sig', key_ops: key_ops || ['sign'] };

  const key = await crypto.subtle.importKey(
    'jwk',
    importable,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  return { key, kid, keyUrl, isDemo, sourcePath: path };
}

/* ─────────────────────────────────────────── per-file work ── */

function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

/**
 * Canonicalize and sign a single HTML page if it contains `[data-signable]`
 * and is not already signed.
 *
 * @param {string} html
 * @param {{ key: CryptoKey, kid: string, keyUrl: string }} opts
 * @returns {Promise<Record<string, any>>}
 */
export async function signPage(html, opts) {
  const { document } = parseHTML(html);

  const signable = document.querySelector('[data-signable]');
  if (!signable) return { skipped: 'no [data-signable]' };

  const existing = document.querySelector('meta[name="vb:signature"]');
  if (existing && existing.getAttribute('content')) {
    return { skipped: 'already signed' };
  }

  /* Signed `url` = the RAW <link rel="canonical"> href ('' when absent),
     the same input <page-info> feeds its verifier (canonicalLinkHref).
     Absolute hrefs are normalized per §G-1; relative ones are kept as
     authored, because the signer cannot know the deployed origin and the
     verifier must not substitute location.href. */
  const canonical = canonicalLinkHref(document);

  const canonicalDoc = buildCanonicalDocument(document, { url: canonical });
  if (!canonicalDoc.content) {
    return { skipped: 'empty canonical content' };
  }

  const json = serializeCanonical(canonicalDoc);
  const hash = await canonicalHash(json);

  const data = new TextEncoder().encode(json);
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    opts.key,
    data
  );
  const signature = bytesToBase64(new Uint8Array(sig));

  /* Inject meta tags into <head>. linkedom keeps the original whitespace
     around when we serialize, so we just append. */
  const head = document.querySelector('head');
  if (!head) {
    throw new Error('document has no <head>');
  }

  const upsertMeta = (name, content) => {
    let el = head.querySelector(`meta[name="${name}"]`);
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute('name', name);
      head.appendChild(el);
    }
    el.setAttribute('content', content);
  };

  upsertMeta('vb:hash', `sha256-${hash}`);
  upsertMeta('vb:signature', signature);
  upsertMeta('vb:signature-algorithm', ALGORITHM);

  let keyLink = head.querySelector('link[rel="author-key"]');
  if (!keyLink) {
    keyLink = document.createElement('link');
    keyLink.setAttribute('rel', 'author-key');
    head.appendChild(keyLink);
  }
  keyLink.setAttribute('href', opts.keyUrl);
  keyLink.setAttribute('data-key-id', opts.kid);

  return {
    signed: true,
    bytes: data.byteLength,
    hash,
    signature,
    // linkedom always writes <!DOCTYPE html>; keep the doctype as authored
    // (lowercase across the site) so signing doesn't change it.
    html: restoreDoctype(html, document.toString())
  };
}

/** Put back the source's doctype exactly as written (linkedom uppercases it). */
function restoreDoctype(source, out) {
  const doctype = /^\s*(<!doctype\b[^>]*>)/i.exec(source)?.[1];
  return doctype ? out.replace(/^<!doctype\b[^>]*>/i, doctype) : out;
}

/* ─────────────────────────────────────────── walker ── */

async function* walkHtml(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkHtml(path);
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      yield path;
    }
  }
}

/* ─────────────────────────────────────────── main ── */

async function main(argv) {
  const args = parseArgs(argv);

  /* Enforce CI/production signing key guard early before checking distDir so
     misconfigured CI/CF Pages builds fail immediately with a clear error. */
  resolvePrivateKeyPath(process.env);

  /* Resolve dist dir relative to CWD so this script works whether invoked
     from repo root (`node scripts/sign-pages.js site/dist/pages`) or from
     site/ (`node ../scripts/sign-pages.js dist/pages`). */
  const distDir = resolve(args.distDir);

  if (!existsSync(distDir)) {
    console.error(`[sign-pages] dist directory not found: ${distDir}`);
    process.exit(args.strict ? 1 : 0);
  }

  const keyOpts = await loadPrivateKey(args, process.env);
  if (!args.quiet) {
    const mode = args.strict ? 'strict' : 'lenient';
    const demo = keyOpts.isDemo ? ' [DEMO KEY]' : '';
    const src = keyOpts.sourcePath ? relative(ROOT, keyOpts.sourcePath) : 'env:VB_PRIVATE_KEY_JWK';
    console.log(`[sign-pages] mode=${mode} kid=${keyOpts.kid} src=${src}${demo}`);
    console.log(`[sign-pages] dist=${relative(ROOT, distDir)}  key-url=${keyOpts.keyUrl}`);
  }

  const summary = { signed: 0, skipped: 0, errors: 0 };
  const errors = [];

  for await (const file of walkHtml(distDir)) {
    let result;
    try {
      const html = await readFile(file, 'utf-8');
      result = await signPage(html, keyOpts);
    } catch (err) {
      summary.errors += 1;
      errors.push({ file, message: err.message });
      if (!args.quiet) {
        console.error(`[sign-pages] error ${relative(ROOT, file)}: ${err.message}`);
      }
      continue;
    }

    if ('skipped' in result) {
      summary.skipped += 1;
      if (!args.quiet && process.env.VB_SIGN_VERBOSE) {
        console.log(`[sign-pages] skip  ${relative(ROOT, file)} (${result.skipped})`);
      }
      continue;
    }

    if ('signed' in result && result.signed) {
      summary.signed += 1;
      if (!args.dryRun) {
        await writeFile(file, result.html, 'utf-8');
      }
      if (!args.quiet) {
        console.log(`[sign-pages] sign  ${relative(ROOT, file)} ${result.bytes}B`);
      }
    }
  }

  console.log(`[sign-pages] summary: signed=${summary.signed} skipped=${summary.skipped} errors=${summary.errors}`);

  if (summary.errors > 0 && args.strict) {
    console.error('[sign-pages] strict mode: build failed due to signing errors');
    for (const { file, message } of errors) {
      console.error(`  ${relative(ROOT, file)}: ${message}`);
    }
    process.exit(1);
  }
}

/* Run only as a CLI; importing (tests) just exposes signPage and key guards. */
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error('[sign-pages] fatal:', err?.message ?? err);
    process.exit(1);
  });
}
