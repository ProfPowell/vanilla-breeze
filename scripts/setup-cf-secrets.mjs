#!/usr/bin/env node
/**
 * setup-cf-secrets: interactive Cloudflare Pages secrets & signing key wizard.
 *
 * Zero-dependency CLI that walks through provisioning Cloudflare Pages secrets
 * for Vanilla Breeze without ever passing secret values on CLI argv or writing
 * private keys to disk.
 *
 * Usage:
 *   node scripts/setup-cf-secrets.mjs [--dry-run] [--project <name>] [--help]
 *   npm run setup:cf-secrets -- --dry-run
 */

import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

/**
 * Exact tracked source directory published by Cook SSG (`site/config/main.js`
 * `siteRoot: 'pages'`) to `site/dist/pages/.well-known/content-keys/<kid>.jwk`
 * and served at `/.well-known/content-keys/<kid>.jwk`.
 */
export const CONTENT_KEYS_DIR = 'site/src/pages/.well-known/content-keys';

export const DEFAULT_PROJECT = 'vanilla-breeze';

const KID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const LINE_BREAK_OR_CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const INVISIBLE = /[\u200b-\u200f\u2060\ufeff]/;
const EMAIL_PATTERN = /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@,;:<>()[\]"\\]+$/;

/* ─────────────────────────────────────────── pure helpers ── */

/**
 * Format CLI usage help text.
 *
 * @returns {string}
 */
export function formatHelp() {
  return [
    'Usage: node scripts/setup-cf-secrets.mjs [options]',
    '',
    'Interactive walkthrough for provisioning Cloudflare Pages secrets and',
    'generating a production ECDSA P-256 page-signing JWK keypair.',
    '',
    'Options:',
    '  --dry-run          Print actions and commands without running wrangler or writing files',
    `  --project <name>   Cloudflare Pages project name (default: ${DEFAULT_PROJECT})`,
    '  -h, --help         Show this help message and exit',
    '',
    'Examples:',
    '  npm run setup:cf-secrets',
    '  npm run setup:cf-secrets -- --dry-run',
    '  npm run setup:cf-secrets -- --project vanilla-breeze-staging',
  ].join('\n');
}

/**
 * Parse CLI arguments for `setup-cf-secrets`.
 *
 * @param {string[]} argv
 * @returns {{ dryRun: boolean, project: string, help: boolean }}
 */
export function parseArgs(argv) {
  const opts = {
    dryRun: false,
    project: DEFAULT_PROJECT,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--project') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --project');
      }
      opts.project = next;
    } else if (arg.startsWith('--project=')) {
      const value = arg.slice('--project='.length);
      if (!value) {
        throw new Error('Missing value for --project');
      }
      opts.project = value;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
}

/**
 * Validate a signing key ID (`kid`) for safe use in URLs and filenames.
 *
 * @param {unknown} kid
 * @returns {boolean}
 */
export function validateKid(kid) {
  return typeof kid === 'string' && KID_PATTERN.test(kid) && !kid.includes('..');
}

/**
 * Generate a fresh ECDSA P-256 JWK signing keypair suitable for
 * `scripts/sign-pages.js` (`VB_PRIVATE_KEY_JWK`) and public publication at
 * `/.well-known/content-keys/<kid>.jwk`.
 *
 * @param {string} kid
 * @returns {Promise<{ publicJwk: Record<string, unknown>, privateJwk: Record<string, unknown> }>}
 */
export async function generateSigningKeyPair(kid) {
  if (!validateKid(kid)) {
    throw new Error(
      `Invalid key ID "${String(kid)}": use 1-64 characters matching [a-zA-Z0-9._-] without ".."`,
    );
  }

  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );

  const exportedPublic = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const exportedPrivate = await crypto.subtle.exportKey('jwk', keyPair.privateKey);

  /** @type {Record<string, unknown>} */
  const publicJwk = {
    kty: exportedPublic.kty,
    crv: exportedPublic.crv,
    x: exportedPublic.x,
    y: exportedPublic.y,
    kid,
    use: 'sig',
    alg: 'ES256',
    key_ops: ['verify'],
  };

  /** @type {Record<string, unknown>} */
  const privateJwk = {
    kty: exportedPrivate.kty,
    crv: exportedPrivate.crv,
    x: exportedPrivate.x,
    y: exportedPrivate.y,
    d: exportedPrivate.d,
    kid,
    use: 'sig',
    alg: 'ES256',
    key_ops: ['sign'],
  };

  return { publicJwk, privateJwk };
}

/**
 * Generate a cryptographically random hex token (`bytes * 2` hex characters).
 *
 * @param {number} [bytes=32]
 * @returns {string}
 */
export function generateToken(bytes = 32) {
  if (!Number.isInteger(bytes) || bytes < 1) {
    throw new RangeError(`bytes must be a positive integer, got ${String(bytes)}`);
  }
  return randomBytes(bytes).toString('hex');
}

/**
 * Validate a single bare email address (matches `functions/_lib/go/email.js` `isAddress`).
 *
 * Rejects display names, comma-separated lists, control characters, and invisible characters.
 *
 * @param {unknown} val
 * @returns {boolean}
 */
export function validateEmail(val) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= 254 &&
    !LINE_BREAK_OR_CONTROL.test(trimmed) &&
    !INVISIBLE.test(trimmed) &&
    EMAIL_PATTERN.test(trimmed)
  );
}

/**
 * Validate a comma-separated list of HTTP(S) origins (for `GO_ALLOWED_ORIGINS`).
 *
 * Rejects empty input, `null` origins, non-HTTP(S) schemes, trailing slashes,
 * and URLs containing paths, query strings, or fragments.
 *
 * @param {unknown} val
 * @returns {boolean}
 */
export function validateOrigins(val) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;

  const entries = trimmed.split(',').map((part) => part.trim());
  if (entries.some((entry) => entry.length === 0)) return false;

  for (const entry of entries) {
    let parsed;
    try {
      parsed = new URL(entry);
    } catch {
      return false;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.origin === 'null') return false;
    if (parsed.origin !== entry) return false;
  }

  return true;
}

/* ─────────────────────────────────────────── wrangler & I/O helpers ── */

/**
 * Compute default monthly key ID (`vb-YYYY-MM`).
 *
 * @returns {string}
 */
function defaultKid() {
  return `vb-${new Date().toISOString().slice(0, 7)}`;
}

/**
 * Verify Cloudflare Wrangler authentication (`npx wrangler whoami`).
 *
 * @param {boolean} dryRun
 * @returns {boolean}
 */
function checkWranglerAuth(dryRun) {
  if (dryRun) {
    console.log('[dry-run] Skipping auth check (would run: npx wrangler whoami)');
    return true;
  }

  console.log('Checking Cloudflare authentication via `npx wrangler whoami`...');
  const result = spawnSync('npx', ['wrangler', 'whoami'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const combined = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const unauthenticated =
    result.status !== 0 ||
    /not authenticated|not logged in|please run `wrangler login`/i.test(combined);

  if (result.error || unauthenticated) {
    console.error('\n✘ Wrangler is not authenticated (or could not be executed).');
    if (result.error) {
      console.error(`  ${result.error.message}`);
    }
    console.error('\nAuthenticate first, then re-run this script:');
    console.error('  npx wrangler login');
    console.error('  npm run setup:cf-secrets\n');
    return false;
  }

  console.log('✓ Wrangler authenticated.\n');
  return true;
}

/**
 * Provision a Cloudflare Pages secret via stdin (never passed on CLI argv).
 *
 * @param {string} name
 * @param {string} value
 * @param {{ project: string, dryRun: boolean }} opts
 * @returns {boolean}
 */
function putSecret(name, value, { project, dryRun }) {
  const args = ['wrangler', 'pages', 'secret', 'put', name, `--project-name=${project}`];
  if (dryRun) {
    console.log(`  [dry-run] Would pipe <redacted> via stdin to: npx ${args.join(' ')}`);
    return true;
  }

  const result = spawnSync('npx', args, {
    input: value,
    encoding: 'utf8',
    stdio: ['pipe', 'inherit', 'inherit'],
  });

  if (result.error) {
    console.error(`  ✘ Failed to run wrangler for ${name}: ${result.error.message}`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`  ✘ wrangler exited with code ${result.status} while setting ${name}`);
    return false;
  }
  console.log(`  ✓ Set secret ${name}`);
  return true;
}

/**
 * Create a line prompter backed by `readline`'s async iterator so both
 * interactive TTY sessions and piped stdin work reliably across async steps.
 *
 * @returns {{ question: (promptText: string) => Promise<string>, close: () => void }}
 */
function createPrompter() {
  const isTTY = Boolean(process.stdin.isTTY);
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: isTTY,
  });
  const lines = rl[Symbol.asyncIterator]();

  return {
    /**
     * Display `promptText` and resolve with the next line of input.
     *
     * @param {string} promptText
     * @returns {Promise<string>}
     */
    async question(promptText) {
      process.stdout.write(promptText);
      const { value, done } = await lines.next();
      if (!isTTY) {
        process.stdout.write('\n');
      }
      if (done) {
        const err = /** @type {Error & { code?: string }} */ (new Error('Input stream closed'));
        err.code = 'ABORT_ERR';
        throw err;
      }
      return value;
    },
    close() {
      rl.close();
    },
  };
}

/**
 * Prompt for a yes/no confirmation.
 *
 * @param {{ question: (promptText: string) => Promise<string> }} rl
 * @param {string} promptText
 * @param {boolean} [defaultYes=false]
 * @returns {Promise<boolean>}
 */
async function askYesNo(rl, promptText, defaultYes = false) {
  const suffix = defaultYes ? '[Y/n]' : '[y/N]';
  while (true) {
    const raw = (await rl.question(`${promptText} ${suffix} `)).trim().toLowerCase();
    if (!raw) return defaultYes;
    if (raw === 'y' || raw === 'yes') return true;
    if (raw === 'n' || raw === 'no') return false;
    console.log('  Please enter y or n.');
  }
}

/* ─────────────────────────────────────────── interactive walkthrough ── */

/**
 * Run the interactive setup walkthrough.
 *
 * @param {string[]} argv
 * @returns {Promise<void>}
 */
async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(formatHelp());
    return;
  }

  console.log('══════════════════════════════════════════════════════════════');
  console.log(' Vanilla Breeze — Cloudflare Pages Secrets Setup');
  console.log(` Project: ${opts.project}${opts.dryRun ? '  [DRY RUN]' : ''}`);
  console.log('══════════════════════════════════════════════════════════════\n');

  if (!checkWranglerAuth(opts.dryRun)) {
    process.exitCode = 1;
    return;
  }

  const rl = createPrompter();
  /** @type {string[]} */
  const secretsSet = [];
  /** @type {string | null} */
  let createdPublicJwkRelPath = null;
  /** @type {string | null} */
  let createdKid = null;
  let remindPreviewDemoKey = false;
  let choseDemoSigning = false;

  const recordSecret = (name, value) => {
    if (putSecret(name, value, opts)) {
      secretsSet.push(name);
      return true;
    }
    return false;
  };

  try {
    /* ── Section 1: Page Signing ── */
    console.log('── Section 1: Page Signing (Required for CF Pages builds) ──');
    console.log('scripts/sign-pages.js fails closed under CF_PAGES=1 unless VB_PRIVATE_KEY_JWK');
    console.log('or VB_ALLOW_DEMO_KEY=1 is configured.');
    console.log('Note: `wrangler pages secret put` sets Production secrets only. Preview');
    console.log('deployments (including `main` and PR branches) still run with CF_PAGES=1');
    console.log('and need VB_ALLOW_DEMO_KEY=1 configured in the Preview environment.');
    console.log('  [A] Generate a fresh production ECDSA P-256 JWK keypair (recommended)');
    console.log('  [B] Keep demo signing for now (prints VB_ALLOW_DEMO_KEY=1 instructions)');
    console.log('  [C] Skip\n');

    let signingChoice = '';
    while (!['a', 'b', 'c'].includes(signingChoice)) {
      const answer = (await rl.question('Choose [A/B/C] (default A): ')).trim().toLowerCase();
      signingChoice = answer || 'a';
      if (!['a', 'b', 'c'].includes(signingChoice)) {
        console.log('  Please enter A, B, or C.');
      }
    }

    if (signingChoice === 'a') {
      const suggestedKid = defaultKid();
      let kid = '';
      while (!kid) {
        const raw = (await rl.question(`Key ID (default ${suggestedKid}): `)).trim() || suggestedKid;
        if (validateKid(raw)) {
          kid = raw;
        } else {
          console.log('  Invalid key ID. Use 1-64 chars matching [a-zA-Z0-9._-] without "..".');
        }
      }

      const { publicJwk, privateJwk } = await generateSigningKeyPair(kid);
      const relPath = `${CONTENT_KEYS_DIR}/${kid}.jwk`;
      const absPath = resolve(ROOT, relPath);

      if (opts.dryRun) {
        console.log(`  [dry-run] Would write public JWK (no private "d" field) to ${relPath}`);
      } else {
        await mkdir(dirname(absPath), { recursive: true });
        await writeFile(absPath, `${JSON.stringify(publicJwk, null, 2)}\n`, 'utf8');
        console.log(`  ✓ Wrote public JWK to ${relPath} (private key kept in memory only)`);
      }

      const privateJson = JSON.stringify(privateJwk);
      recordSecret('VB_PRIVATE_KEY_JWK', privateJson);

      createdPublicJwkRelPath = relPath;
      createdKid = kid;
      remindPreviewDemoKey = true;

      console.log('\n  Important follow-up for Page Signing:');
      console.log(`    1. Commit ${relPath} so browsers can verify /.well-known/content-keys/${kid}.jwk`);
      console.log('       (and optionally register it in site/src/pages/.well-known/content-authenticity.json).');
      console.log('    2. Set VB_ALLOW_DEMO_KEY=1 in Preview ONLY (not Production) so `main` and PR preview');
      console.log('       branches build with the demo key while Production stays fail-closed on VB_PRIVATE_KEY_JWK:');
      console.log(`       Cloudflare Dashboard → Workers & Pages → ${opts.project} → Settings → Variables and Secrets → Preview\n`);
    } else if (signingChoice === 'b') {
      choseDemoSigning = true;
      console.log('\n  To keep demo signing enabled on Cloudflare Pages:');
      console.log(`    • Cloudflare Dashboard → Workers & Pages → ${opts.project} → Settings → Variables and Secrets`);
      console.log('    • Add VB_ALLOW_DEMO_KEY = 1 to BOTH Preview and Production.');
      console.log('    • Note: plain build-time env vars for Preview/Production are configured in the');
      console.log(`      Cloudflare Dashboard, or as a secret via: npx wrangler pages secret put VB_ALLOW_DEMO_KEY --project-name=${opts.project}\n`);
    } else {
      remindPreviewDemoKey = true;
      console.log('  Skipped page signing configuration.');
      console.log('  Reminder: ensure VB_ALLOW_DEMO_KEY=1 is set in Preview so preview branches build.\n');
    }

    /* ── Section 2: Analytics Stats Auth ── */
    console.log('── Section 2: Analytics Stats Auth (functions/_middleware.js) ──');
    console.log('/api/analytics/stats fails closed (503) unless VB_ADMIN_TOKEN or');
    console.log('VB_STATS_USER + VB_STATS_PASS is configured.');
    console.log('  [G] Auto-generate a 64-character hex VB_ADMIN_TOKEN (recommended)');
    console.log('  [P] Paste a custom VB_ADMIN_TOKEN');
    console.log('  [S] Skip VB_ADMIN_TOKEN\n');

    let tokenChoice = '';
    while (!['g', 'p', 's'].includes(tokenChoice)) {
      const answer = (await rl.question('VB_ADMIN_TOKEN [G/P/S] (default G): ')).trim().toLowerCase();
      tokenChoice = answer || 'g';
      if (!['g', 'p', 's'].includes(tokenChoice)) {
        console.log('  Please enter G, P, or S.');
      }
    }

    if (tokenChoice === 'g') {
      const token = generateToken(32);
      if (recordSecret('VB_ADMIN_TOKEN', token)) {
        console.log('\n  Save this generated VB_ADMIN_TOKEN in your password manager now (shown once):');
        console.log(`    ${token}\n`);
      }
    } else if (tokenChoice === 'p') {
      const pasted = (await rl.question('Paste VB_ADMIN_TOKEN (leave blank to skip): ')).trim();
      if (pasted) {
        recordSecret('VB_ADMIN_TOKEN', pasted);
      } else {
        console.log('  Skipped VB_ADMIN_TOKEN.');
      }
    } else {
      console.log('  Skipped VB_ADMIN_TOKEN.');
    }

    if (await askYesNo(rl, 'Also configure HTTP Basic Auth (VB_STATS_USER + VB_STATS_PASS)?', false)) {
      const user = (await rl.question('VB_STATS_USER (leave blank to skip): ')).trim();
      if (user) {
        const autoPass = await askYesNo(rl, 'Auto-generate VB_STATS_PASS?', true);
        let pass = '';
        if (autoPass) {
          pass = generateToken(24);
        } else {
          pass = (await rl.question('Paste VB_STATS_PASS: ')).trim();
        }
        if (pass) {
          recordSecret('VB_STATS_USER', user);
          if (recordSecret('VB_STATS_PASS', pass) && autoPass) {
            console.log('\n  Save this generated VB_STATS_PASS in your password manager now (shown once):');
            console.log(`    ${pass}\n`);
          }
        } else {
          console.log('  Skipped Basic Auth (empty password).');
        }
      } else {
        console.log('  Skipped Basic Auth.');
      }
    }
    console.log('');

    /* ── Section 3: Optional /go/* Mail & Contact Endpoints ── */
    console.log('── Section 3: Optional /go/* Mail & Contact Endpoints ──');
    if (await askYesNo(rl, 'Configure /go/* mail/contact secrets? (default No — leaves them safely closed)', false)) {
      // GO_EMAIL_SECRET
      let emailSecretMode = '';
      while (!['g', 'p', 's'].includes(emailSecretMode)) {
        const answer = (
          await rl.question('GO_EMAIL_SECRET — [G] Auto-generate (64 hex) / [P] Paste (>= 32 chars) / [S] Skip (default G): ')
        ).trim().toLowerCase();
        emailSecretMode = answer || 'g';
      }
      if (emailSecretMode === 'g') {
        const secret = generateToken(32);
        if (recordSecret('GO_EMAIL_SECRET', secret)) {
          console.log('\n  Save this generated GO_EMAIL_SECRET in your password manager now (shown once):');
          console.log(`    ${secret}\n`);
        }
      } else if (emailSecretMode === 'p') {
        while (true) {
          const pasted = (await rl.question('Paste GO_EMAIL_SECRET (>= 32 chars, blank to skip): ')).trim();
          if (!pasted) {
            console.log('  Skipped GO_EMAIL_SECRET.');
            break;
          }
          if (pasted.length < 32) {
            console.log('  GO_EMAIL_SECRET should be at least 32 characters.');
            continue;
          }
          recordSecret('GO_EMAIL_SECRET', pasted);
          break;
        }
      } else {
        console.log('  Skipped GO_EMAIL_SECRET.');
      }

      // CONTACT_TO
      while (true) {
        const raw = (await rl.question('CONTACT_TO recipient email address (blank to skip): ')).trim();
        if (!raw) {
          console.log('  Skipped CONTACT_TO.');
          break;
        }
        if (!validateEmail(raw)) {
          console.log('  Invalid email address. Enter a single bare address like contact@vanilla-breeze.com.');
          continue;
        }
        recordSecret('CONTACT_TO', raw);
        break;
      }

      // RESEND_API_KEY (never logged)
      const resendKey = (await rl.question('RESEND_API_KEY (blank to skip; value will never be logged): ')).trim();
      if (resendKey) {
        recordSecret('RESEND_API_KEY', resendKey);
      } else {
        console.log('  Skipped RESEND_API_KEY.');
      }

      // RESEND_FROM
      const resendFrom = (await rl.question('RESEND_FROM sender address (e.g. noreply@vanilla-breeze.com, blank to skip): ')).trim();
      if (resendFrom) {
        recordSecret('RESEND_FROM', resendFrom);
      } else {
        console.log('  Skipped RESEND_FROM.');
      }

      // GO_ALLOWED_ORIGINS
      while (true) {
        const raw = (
          await rl.question('GO_ALLOWED_ORIGINS comma-separated HTTP(S) origins (blank for same-origin only): ')
        ).trim();
        if (!raw) {
          console.log('  Skipped GO_ALLOWED_ORIGINS (same-origin only).');
          break;
        }
        if (!validateOrigins(raw)) {
          console.log('  Invalid origins. Use comma-separated origins without paths or trailing slashes, e.g.:');
          console.log('    https://vanilla-breeze.com,https://staging.vanilla-breeze.com');
          continue;
        }
        const normalized = raw.split(',').map((s) => s.trim()).join(',');
        recordSecret('GO_ALLOWED_ORIGINS', normalized);
        break;
      }

      // GO_EMAIL_RECORD_ONLY
      if (await askYesNo(rl, 'Set GO_EMAIL_RECORD_ONLY=1 (staging audit-only mode; records in KV without sending)?', false)) {
        recordSecret('GO_EMAIL_RECORD_ONLY', '1');
      }
      console.log('');
    } else {
      console.log('  Left /go/* mail & contact secrets unconfigured (endpoints stay safely closed).\n');
    }
  } finally {
    rl.close();
  }

  /* ── Section 4: Summary & Next Commands ── */
  console.log('══════════════════════════════════════════════════════════════');
  console.log(` Summary${opts.dryRun ? ' (DRY RUN — no changes applied)' : ''}`);
  console.log('══════════════════════════════════════════════════════════════');

  if (secretsSet.length > 0) {
    console.log(`Secrets ${opts.dryRun ? 'planned' : 'configured'} on "${opts.project}":`);
    for (const name of secretsSet) {
      console.log(`  • ${name}`);
    }
  } else {
    console.log('No Cloudflare Pages secrets were modified.');
  }

  if (createdPublicJwkRelPath) {
    console.log(`\nPublic signing key ${opts.dryRun ? 'to be created' : 'created'} (commit this file):`);
    console.log(`  • ${createdPublicJwkRelPath}`);
    console.log(`    Published at: /.well-known/content-keys/${createdKid}.jwk`);
  }

  if (remindPreviewDemoKey) {
    console.log('\nPreview environment reminder (required for `main` & PR preview builds):');
    console.log(`  • Set VB_ALLOW_DEMO_KEY=1 in Preview ONLY (leave Production unset):`);
    console.log(`    Cloudflare Dashboard → Workers & Pages → ${opts.project} → Settings → Variables and Secrets → Preview`);
  } else if (choseDemoSigning) {
    console.log('\nDemo signing reminder:');
    console.log(`  • Add VB_ALLOW_DEMO_KEY=1 to BOTH Preview and Production in Cloudflare Dashboard → Workers & Pages → ${opts.project} → Settings → Variables and Secrets`);
  }

  console.log('\nNext commands:');
  if (createdPublicJwkRelPath) {
    console.log(`  git add ${createdPublicJwkRelPath}`);
    console.log(`  git commit -m "chore(keys): publish content signing public key ${createdKid}"`);
  }
  console.log('  git push origin main');
  console.log('  npm run audit:deploy');
  console.log('  curl -i https://vanilla-breeze.com/api/analytics/stats');
  console.log('  curl -i -H "Authorization: Bearer <VB_ADMIN_TOKEN>" https://vanilla-breeze.com/api/analytics/stats');
  console.log('');
}

/* Run only when invoked directly as a CLI; importing exposes pure helpers for tests. */
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((err) => {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ABORT_ERR') {
      console.error('\nAborted.');
      process.exit(130);
    }
    console.error('[setup-cf-secrets] fatal:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
