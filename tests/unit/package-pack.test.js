/**
 * Tarball invariants for `npm pack --dry-run --json`.
 *
 * Verifies the published package ships required entrypoints, CLI bin,
 * TypeScript declarations, Custom Elements Manifest, and standalone
 * component/theme/llms bundles, contains zero leaked source maps or orphaned
 * accent theme CSS files, and resolves every `package.json` `exports` target
 * inside the packed file list.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** @typedef {{ path: string, size: number, mode: number }} PackFile */
/** @typedef {{ id: string, name: string, version: string, size: number, unpackedSize: number, entryCount: number, files: PackFile[] }} PackSummary */

/**
 * Run `npm pack --dry-run --json` with an isolated cache directory so the test
 * works reliably in read-only or sandboxed home environments.
 *
 * @returns {PackSummary}
 */
function runNpmPackDryRun() {
  const cacheDir = mkdtempSync(join(tmpdir(), 'vb-npm-pack-cache-'));
  try {
    const raw = execFileSync(
      'npm',
      ['pack', '--dry-run', '--json', '--cache', cacheDir],
      {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    const jsonStart = raw.indexOf('[');
    assert.ok(jsonStart !== -1, 'npm pack --dry-run --json did not emit a JSON array');
    const parsed = /** @type {PackSummary[]} */ (JSON.parse(raw.slice(jsonStart)));
    assert.equal(parsed.length, 1, 'Expected a single tarball entry from npm pack');
    return parsed[0];
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
}

/**
 * Flatten string targets from a package.json `exports` value.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function collectExportTargets(value) {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') {
    return Object.values(value).flatMap(collectExportTargets);
  }
  return [];
}

const pack = runNpmPackDryRun();
const packedPaths = pack.files.map((file) => file.path);
const packedSet = new Set(packedPaths);
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const REQUIRED_FILES = [
  'package.json',
  'README.md',
  'LICENSE',
  'bin/vb-check.js',
  'src/types.d.ts',
  'src/lib/vb-element.js',
  'src/lib/vb-record.js',
  'src/lib/vb-collection.js',
  'custom-elements.json',
  'dist/cdn/vanilla-breeze.js',
  'dist/cdn/vanilla-breeze.css',
  'dist/cdn/vanilla-breeze-core.js',
  'dist/cdn/vanilla-breeze-core.css',
  'dist/cdn/vanilla-breeze-charts.js',
  'dist/cdn/vanilla-breeze-charts.css',
  'dist/cdn/vanilla-breeze-labs.js',
  'dist/cdn/vanilla-breeze-labs.css',
  'dist/cdn/vanilla-breeze-tune.js',
  'dist/cdn/emoji-extended.js',
  'dist/cdn/form-request.js',
  'dist/cdn/llms/llms.txt',
  'dist/cdn/llms/llms-full.txt',
];

const EXCLUDED_FILES = [
  'dist/cdn/budget-report.json',
  'dist/cdn/doc-extras.js',
  'dist/cdn/sw.js',
];

const RETIRED_ACCENT_THEMES = [
  'amber.css',
  'coral.css',
  'emerald.css',
  'forest.css',
  'indigo.css',
  'lavender.css',
  'ocean.css',
  'rose.css',
  'slate.css',
  'sunset.css',
];

describe('npm pack tarball invariants', () => {
  test('tarball metadata is well-formed', () => {
    assert.equal(pack.name, pkg.name);
    assert.equal(pack.version, pkg.version);
    assert.equal(pack.entryCount, pack.files.length);
    assert.ok(pack.size > 0, 'tarball compressed size must be > 0');
    assert.ok(pack.unpackedSize > 0, 'tarball unpacked size must be > 0');
  });

  test('required entrypoints, lib modules, types, and CEM are included', () => {
    const missing = REQUIRED_FILES.filter((file) => !packedSet.has(file));
    assert.deepEqual(missing, [], `Missing required files in tarball: ${missing.join(', ')}`);
  });

  test('standalone component bundles (dist/cdn/components/*.js) are included', () => {
    const components = packedPaths.filter(
      (file) => file.startsWith('dist/cdn/components/') && file.endsWith('.js'),
    );
    assert.ok(
      components.length > 0,
      'Expected dist/cdn/components/*.js bundles in tarball',
    );
  });

  test('zero .map source map files leak into the tarball', () => {
    const maps = packedPaths.filter((file) => file.endsWith('.map'));
    assert.deepEqual(maps, [], `Leaked .map files in tarball: ${maps.join(', ')}`);
    assert.ok(
      !packedSet.has('dist/cdn/vanilla-breeze-tune.js.map'),
      'dist/cdn/vanilla-breeze-tune.js.map must not leak into tarball',
    );
  });

  test('opt-in ./labs-tune export resolves in the tarball', () => {
    assert.equal(pkg.exports?.['./labs-tune'], './dist/cdn/vanilla-breeze-tune.js');
    assert.ok(
      packedSet.has('dist/cdn/vanilla-breeze-tune.js'),
      'exports["./labs-tune"] -> "./dist/cdn/vanilla-breeze-tune.js" is missing from tarball',
    );
  });

  test('excluded internal CDN artifacts and icon fonts do not leak', () => {
    const leaked = EXCLUDED_FILES.filter((file) => packedSet.has(file));
    assert.deepEqual(leaked, [], `Excluded files leaked into tarball: ${leaked.join(', ')}`);

    const leakedIconFonts = packedPaths.filter((file) =>
      file.startsWith('dist/cdn/packs/icons/fonts/'),
    );
    assert.deepEqual(
      leakedIconFonts,
      [],
      `Excluded icon font files leaked into tarball: ${leakedIconFonts.join(', ')}`,
    );
  });

  test('zero orphaned accent theme CSS files leak into dist/cdn/themes/', () => {
    const leakedRetired = RETIRED_ACCENT_THEMES.map((name) => `dist/cdn/themes/${name}`).filter(
      (file) => packedSet.has(file),
    );
    assert.deepEqual(
      leakedRetired,
      [],
      `Retired accent theme CSS leaked into tarball: ${leakedRetired.join(', ')}`,
    );

    const manifest = JSON.parse(readFileSync('dist/cdn/themes/manifest.json', 'utf8'));
    const manifestThemeIds = new Set(Object.keys(manifest));
    const packedThemeCss = packedPaths.filter(
      (file) => file.startsWith('dist/cdn/themes/') && file.endsWith('.css'),
    );
    assert.ok(packedThemeCss.length > 0, 'Expected theme CSS files in dist/cdn/themes/');

    const orphaned = packedThemeCss.filter((file) => {
      const id = file.slice('dist/cdn/themes/'.length, -'.css'.length);
      return !manifestThemeIds.has(id);
    });
    assert.deepEqual(
      orphaned,
      [],
      `Orphaned theme CSS files not listed in dist/cdn/themes/manifest.json: ${orphaned.join(', ')}`,
    );
  });

  test('every package.json export, bin, and top-level entry resolves in the tarball', () => {
    const topLevelEntries = [
      ['main', pkg.main],
      ['module', pkg.module],
      ['style', pkg.style],
      ['types', pkg.types],
      ['customElements', pkg.customElements],
    ];
    for (const [field, target] of topLevelEntries) {
      if (typeof target !== 'string') continue;
      const normalized = target.replace(/^\.\//, '');
      assert.ok(
        packedSet.has(normalized),
        `package.json "${field}" -> "${target}" is missing from npm pack tarball`,
      );
    }

    for (const [binName, target] of Object.entries(pkg.bin ?? {})) {
      if (typeof target !== 'string') continue;
      const normalized = target.replace(/^\.\//, '');
      assert.ok(
        packedSet.has(normalized),
        `package.json bin["${binName}"] -> "${target}" is missing from npm pack tarball`,
      );
    }

    for (const [exportKey, exportVal] of Object.entries(pkg.exports ?? {})) {
      for (const target of collectExportTargets(exportVal)) {
        const normalized = target.replace(/^\.\//, '');
        if (normalized.includes('*')) {
          const [prefix, suffix] = normalized.split('*');
          const matches = packedPaths.filter(
            (file) => file.startsWith(prefix) && file.endsWith(suffix),
          );
          assert.ok(
            matches.length > 0,
            `exports["${exportKey}"] -> "${target}" matched 0 files in npm pack tarball`,
          );
        } else {
          assert.ok(
            packedSet.has(normalized),
            `exports["${exportKey}"] -> "${target}" is missing from npm pack tarball`,
          );
        }
      }
    }
  });
});
