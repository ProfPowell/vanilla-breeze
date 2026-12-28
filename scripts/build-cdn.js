#!/usr/bin/env node
/**
 * Build CDN distribution files using esbuild
 *
 * Creates stable-named bundled files for CDN distribution:
 * - cdn/vanilla-breeze.css (all components, core themes only — decorative
 *   themes load à la carte from cdn/themes/*.css)
 * - cdn/vanilla-breeze-core.css (slim, core components only)
 * - cdn/vanilla-breeze-charts.css (charts add-on)
 * - cdn/vanilla-breeze-dev.css (debug/wireframe add-on)
 * - cdn/vanilla-breeze.js (full bundle, backwards compat)
 * - cdn/vanilla-breeze-core.js (slim, core components only)
 * - cdn/vanilla-breeze-extras.js (niche/heavy components)
 * - cdn/doc-extras.js (docs-only external components)
 * - cdn/vanilla-breeze-dev.js (debug utilities)
 * - cdn/vanilla-breeze-tune.js (Labs opt-in dev-only live page tuner)
 * - cdn/themes/*.css (individual theme files)
 * - cdn/themes/manifest.json (theme metadata)
 * - cdn/components/*.js (individual component files)
 * - cdn/components/manifest.json (component metadata)
 * - cdn/sw.js (service worker)
 *
 * These files can be referenced via GitHub Pages or unpkg after npm publish.
 */

import * as esbuild from 'esbuild';
import { mkdirSync, existsSync, readdirSync, readFileSync, writeFileSync, statSync, cpSync } from 'fs';
import { join, dirname, basename } from 'path';
import { fileURLToPath } from 'url';
import { gzipSync } from 'zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');
const DIST = join(ROOT, 'dist');
const CDN = join(DIST, 'cdn');

// Read version from package.json, suffix with the current git commit SHA.
// The SW CACHE_NAME (vb-${VERSION}) then changes on every deploy so stale
// caches get evicted, AND two builds from the same commit produce the
// same bundle bytes — the audit-deploy-parity script can then verify
// bit-for-bit parity between local and prod when they're built from the
// same commit. A timestamp would always diff, making audits noisy.
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'));
let BUILD_STAMP = 'dev';
try {
  const { execSync } = await import('node:child_process');
  BUILD_STAMP = execSync('git rev-parse --short HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
} catch {
  // Not a git checkout (CI fallback, shouldn't happen in normal use).
  BUILD_STAMP = String(Date.now());
}
const VERSION = `${pkg.version}-${BUILD_STAMP}`;

// Common esbuild options for JS builds
const JS_DEFAULTS = {
  bundle: true,
  minify: true,
  format: /** @type {const} */ ('esm'),
  target: ['es2022'],
  legalComments: /** @type {const} */ ('none'),
  sourcemap: /** @type {const} */ ('linked'),
  define: {
    '__VB_VERSION__': JSON.stringify(VERSION),
  },
};

// Common esbuild options for CSS builds
const CSS_DEFAULTS = {
  bundle: true,
  minify: true,
  sourcemap: /** @type {const} */ ('linked'),
  // Self-hosted fonts referenced from bundled CSS (the a11y-dyslexia theme's
  // Atkinson Hyperlegible faces) are emitted next to the output as
  // fonts/<name>.woff2 — dist/cdn/fonts/ for the main bundles. Packs
  // override both keys with their own copy loader + folder.
  loader: /** @type {Record<string, import('esbuild').Loader>} */ ({ '.woff2': 'file' }),
  assetNames: 'fonts/[name]',
};

// Ensure directories exist
for (const dir of [CDN, join(CDN, 'themes'), join(CDN, 'components'), join(CDN, 'packs')]) {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * Fix esbuild stripping leading zeros in @property initial-value declarations.
 * Chrome's @property parser strictly requires leading zeros (e.g., 0.25rem not .25rem).
 */
function fixAtPropertyLeadingZeros(filePath) {
  const css = readFileSync(filePath, 'utf-8');
  const fixed = css.replace(
    /(@property\s+[^{]+\{[^}]*initial-value:\s*)\.(\d)/g,
    '$10.$2'
  );
  if (fixed !== css) {
    writeFileSync(filePath, fixed);
  }
}

/**
 * Build individual theme CSS files and manifest
 */
// Theme tier classification for manifest metadata.
// Core themes are bundled in the main CSS bundles (instant switching).
// Showcase themes are prominently featured on-demand themes.
// Community themes are available but not prominent.
const CORE_THEME_IDS = new Set([
  'default', 'ocean', 'forest', 'sunset', 'rose', 'lavender',
  'coral', 'slate', 'emerald', 'amber', 'indigo',
  'modern', 'minimal', 'classic',
]);
const SHOWCASE_THEME_IDS = new Set([
  'journal',
  'swiss', 'brutalist', 'art-deco', 'editorial',
  'genai', 'glassmorphism', 'startup',
  'organic', 'rough', 'cyber',
  'vaporwave', 'neumorphism', 'bauhaus', 'claymorphism',
  'alpha1999', 'super2026',
  'win9x', 'nes', '8bit',
  // Brand demo themes (mcdonalds, starbucks, ibm, anthropic) are not
  // shipped: they live in demos/alpenglow/themes/ as a site-only demo.
]);

function getThemeTier(themeId) {
  if (CORE_THEME_IDS.has(themeId)) return 'core';
  if (SHOWCASE_THEME_IDS.has(themeId)) return 'showcase';
  return 'community';
}

/**
 * The cascade-layer order statement from src/main.css, verbatim.
 *
 * Standalone theme files self-declare @layer bundle-theme. A layer is ordered
 * by its FIRST appearance in the document, so a theme <link> that precedes
 * the bundle (the docs boot script document.writes the saved theme before
 * the core stylesheet to avoid a flash) would otherwise declare bundle-theme
 * first — and lowest. Prefixing the same order statement makes the file
 * order-safe; a later identical statement in the bundle is a no-op.
 *
 * @returns {string}
 */
function layerOrderStatement() {
  const main = readFileSync(join(SRC, 'main.css'), 'utf-8');
  const match = main.match(/^@layer\s+[^;{]+;/m);
  if (!match) throw new Error('src/main.css: layer order statement not found');
  return match[0].replace(/\s+/g, ' ');
}

/**
 * Prefix a built standalone stylesheet with the layer-order statement, after
 * any font import statements esbuild hoisted to the top (a layer statement may not
 * precede an import). Used for the theme files and the charts add-on — any
 * self-layered file a page may <link> before the bundle.
 *
 * @param {string} outPath
 * @param {string} layerOrder
 */
function prefixLayerOrder(outPath, layerOrder) {
  const built = readFileSync(outPath, 'utf-8');
  // Font URLs carry `;` inside their quotes (wght@400;700), so match the
  // quoted string as a unit rather than scanning for the first `;`.
  const leadingImports = built.match(/^(?:@import\s*(?:url\()?\s*(?:"[^"]*"|'[^']*')[^;]*;\s*)*/)?.[0] ?? '';
  writeFileSync(outPath, `${leadingImports}${layerOrder}${built.slice(leadingImports.length)}`);
}

async function buildThemes() {
  const themesDir = join(SRC, 'tokens', 'themes');
  const outDir = join(CDN, 'themes');
  const manifest = {};
  const layerOrder = layerOrderStatement();

  // DTCG sibling artifacts share the same loop. Imported lazily so a
  // serializer change doesn't reach build until the theme step runs.
  const { serializeDTCG } = await import('../src/lib/dtcg/dtcg-serialize.js');
  const { extractBaseBlock, extractDarkBlock, parseDeclarations, parseDefaultDeclarations } =
    await import('../src/lib/dtcg/theme-css-parse.js');

  // Library defaults a theme's var() may point at. They are only used to
  // work out values; the token files still list just what the theme sets.
  const tokensDir = join(SRC, 'tokens');
  const libraryLight = [];
  const libraryDark = [];
  for (const dir of [tokensDir, join(tokensDir, 'extensions')]) {
    for (const f of readdirSync(dir).filter(f => f.endsWith('.css') && f !== 'index.css')) {
      const css = readFileSync(join(dir, f), 'utf-8');
      libraryLight.push(...parseDefaultDeclarations(css));
      libraryDark.push(...parseDefaultDeclarations(css, { dark: true }));
    }
  }

  const files = readdirSync(themesDir).filter(f => {
    // Include brand and extreme themes, skip access, index, and template files
    if (!f.endsWith('.css')) return false;
    if (f.startsWith('_access-')) return false;
    if (f === 'index.css') return false;
    if (f.includes('template')) return false;
    return f.startsWith('_brand-') || f.startsWith('_extreme-');
  });

  console.log(`Building ${files.length} individual theme files...`);

  let dtcgCount = 0;
  let dtcgDarkCount = 0;

  for (const file of files) {
    // Derive output name: _brand-ocean.css -> ocean.css, _extreme-cyber.css -> cyber.css
    const name = file
      .replace(/^_brand-/, '')
      .replace(/^_extreme-/, '');
    const themeId = name.replace('.css', '');

    // outdir is cdn/ (not cdn/themes/) so the fonts a theme imports from
    // src/fonts/ land in the one shared cdn/fonts/ folder; esbuild writes
    // the url() in the theme as ../fonts/<name>.woff2.
    await esbuild.build({
      ...CSS_DEFAULTS,
      entryPoints: [{ in: join(themesDir, file), out: `themes/${themeId}` }],
      outdir: CDN,
      write: true,
      logLevel: 'silent',
    });

    const outPath = join(outDir, name);
    // Order-safety prefix — see layerOrderStatement() / prefixLayerOrder().
    prefixLayerOrder(outPath, layerOrder);

    const size = statSync(outPath).size;
    const entry = {
      file: name,
      size,
      tier: getThemeTier(themeId),
    };

    // ── DTCG sibling artifact ────────────────────────────────────────────
    // Read the source CSS (NOT the bundled one — esbuild may have
    // inlined imports we don't want to re-walk). Parse the base + dark
    // blocks, run them through the same serializer <theme-export> uses.
    try {
      const sourceCss = readFileSync(join(themesDir, file), 'utf-8');
      const baseEntries = parseDeclarations(extractBaseBlock(sourceCss, themeId));
      if (baseEntries.length > 0) {
        const dtcg = serializeDTCG(baseEntries, {
          vbVersion: pkg.version,
          context: libraryLight,
        });
        const dtcgName = `${themeId}.tokens.json`;
        writeFileSync(join(outDir, dtcgName), JSON.stringify(dtcg, null, 2));
        entry.dtcg = dtcgName;
        dtcgCount++;
      }

      const darkBlock = extractDarkBlock(sourceCss, themeId);
      if (darkBlock) {
        const darkEntries = parseDeclarations(darkBlock);
        if (darkEntries.length > 0) {
          const dtcgDark = serializeDTCG(darkEntries, {
            vbVersion: pkg.version,
            // Later entries win: the theme's light values over the library's.
            context: [...libraryLight, ...libraryDark, ...baseEntries],
          });
          const dtcgDarkName = `${themeId}-dark.tokens.json`;
          writeFileSync(join(outDir, dtcgDarkName), JSON.stringify(dtcgDark, null, 2));
          entry.dtcgDark = dtcgDarkName;
          dtcgDarkCount++;
        }
      }
    } catch (err) {
      console.warn(`  ⚠ DTCG generation failed for ${themeId}: ${err.message}`);
    }

    manifest[themeId] = entry;
  }

  writeFileSync(
    join(outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2)
  );

  console.log(`  ${files.length} themes → dist/cdn/themes/`);
  console.log(`  ${dtcgCount} DTCG (.tokens.json), ${dtcgDarkCount} with -dark variants`);
  console.log(`  manifest.json written (${Object.keys(manifest).length} entries)`);

  // ── Public-token-set catalog (Phase 4) ──────────────────────────────
  // Vendored under src/data/theme-catalog/. Copied into
  // the CDN tree so <theme-catalog> can fetch it from /cdn/themes/catalog.
  // Source-of-truth files are the vendored ones; these are runtime mirrors.
  const catalogSrc = join(SRC, 'data', 'theme-catalog');
  const catalogOut = join(outDir, 'catalog');
  if (existsSync(catalogSrc)) {
    cpSync(catalogSrc, catalogOut, { recursive: true });
    const catalogFiles = readdirSync(catalogOut).filter(f => f.endsWith('.json'));
    console.log(`  catalog: ${catalogFiles.length} files copied to dist/cdn/themes/catalog/`);
  }
}

/**
 * Every custom element tag a module registers, in source order.
 *
 * Both registration forms count. Matching only customElements.define misses
 * everything registered through registerComponent (icon-wc), and taking only
 * the first match misses every extra tag a chunk defines — image-map registers
 * map-area first, so keying the manifest on the first tag left <image-map>
 * itself unable to autoload unless it happened to contain a <map-area> child.
 *
 * @param {string} source
 * @returns {string[]} tag names, deduped
 */
function extractTagNames(source) {
  const matches = source.matchAll(
    /(?:customElements\.define|registerComponent)\(\s*['"]([^'"]+)['"]/g
  );
  return [...new Set([...matches].map(m => m[1]))];
}

/**
 * Build individual component JS files and manifest
 *
 * Each chunk is self-contained: every one re-bundles vb-element,
 * bundle-registry and whatever shared libs it touches (94 of 95 do), which
 * is ~1.3 MB / 300 KB gz across all chunks versus 775 KB / 258 KB with
 * esbuild code splitting. Splitting was measured and rejected (6xxy): the
 * per-component files are a documented contract for cherry-picking a single
 * component (<script type="module" src="/cdn/components/x.js">) and for
 * copying one file elsewhere; hashed shared chunks with relative imports would
 * break the second. A page pays the duplication only per autoloaded
 * component, and the autoloader fetches one file per tag.
 */
async function buildComponents() {
  const wcDir = join(SRC, 'web-components');
  const outDir = join(CDN, 'components');
  const manifest = {};

  const dirs = readdirSync(wcDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name);

  console.log(`Building individual component files...`);
  let count = 0;

  for (const dir of dirs) {
    const logicPath = join(wcDir, dir, 'logic.js');
    if (!existsSync(logicPath)) continue;

    // Every tag this chunk registers — a chunk may define several.
    const content = readFileSync(logicPath, 'utf-8');
    const tagNames = extractTagNames(content);
    if (!tagNames.length) continue;

    // Sibling modules (e.g. social-embed/providers/*.js) must be imported by
    // logic.js itself, before it defines the element: the chunk is built from
    // logic.js alone, and a define that runs before registration upgrades
    // parsed markup against an empty registry.
    try {
      await esbuild.build({
        ...JS_DEFAULTS,
        entryPoints: [logicPath],
        outfile: join(outDir, `${dir}.js`),
        logLevel: 'silent',
        ignoreAnnotations: true,
      });

      const outPath = join(outDir, `${dir}.js`);
      const size = statSync(outPath).size;
      // One entry per tag; several tags legitimately share a chunk. The
      // autoloader keys by tag and the browser dedupes the import() by URL.
      for (const tagName of tagNames) {
        manifest[tagName] = { file: `${dir}.js`, size };
      }
      count++;
    } catch {
      // Skip components that fail to build individually
      console.warn(`  Warning: skipped ${dir} (build error)`);
    }
  }

  // Also handle icon-wc, whose entry is icon-wc/icon-wc.js rather than logic.js
  // so the loop above skips it entirely.
  const iconPath = join(wcDir, 'icon-wc', 'icon-wc.js');
  if (existsSync(iconPath) && !manifest['icon-wc']) {
    try {
      await esbuild.build({
        ...JS_DEFAULTS,
        entryPoints: [iconPath],
        outfile: join(outDir, 'icon-wc.js'),
        logLevel: 'silent',
        ignoreAnnotations: true,
      });

      const outPath = join(outDir, 'icon-wc.js');
      const size = statSync(outPath).size;
      const iconContent = readFileSync(iconPath, 'utf-8');
      for (const tagName of extractTagNames(iconContent)) {
        manifest[tagName] = { file: 'icon-wc.js', size };
      }
    } catch {
      console.warn('  Warning: skipped icon-wc (build error)');
    }
  }

  writeFileSync(
    join(outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2)
  );

  console.log(`  ${count} components → dist/cdn/components/`);
  console.log(`  manifest.json written (${Object.keys(manifest).length} entries)`);
}

/**
 * Build bundle packages (theme + effects + components per bundle)
 */
async function buildPacks() {
  const packsDir = join(SRC, 'packs');
  if (!existsSync(packsDir)) return;

  const outDir = join(CDN, 'packs');
  const manifest = {};
  const layerOrder = layerOrderStatement();

  const packs = readdirSync(packsDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name);

  if (!packs.length) return;

  console.log(`Building ${packs.length} pack(s)...`);

  for (const name of packs) {
    const packSrc = join(packsDir, name);
    const entry = {};

    // Detect pack format: functional packs have {name}.js / {name}.css,
    // aesthetic packs have {name}.theme.css / {name}.effects.js / etc.
    const isFunctional = existsSync(join(packSrc, `${name}.js`));

    if (isFunctional) {
      // --- Functional pack: single JS + CSS entry ---
      const jsSrc = join(packSrc, `${name}.js`);
      const cssSrc = join(packSrc, `${name}.css`);

      if (existsSync(jsSrc)) {
        const fullJsOut = join(outDir, `${name}.full.js`);
        await esbuild.build({ ...JS_DEFAULTS, entryPoints: [jsSrc], outfile: fullJsOut, logLevel: 'silent', ignoreAnnotations: true });
        entry.fullJs = { file: `${name}.full.js`, size: statSync(fullJsOut).size };
      }

      if (existsSync(cssSrc)) {
        const fullCssOut = join(outDir, `${name}.full.css`);
        await esbuild.build({ ...CSS_DEFAULTS, entryPoints: [cssSrc], outfile: fullCssOut, logLevel: 'silent' });
        prefixLayerOrder(fullCssOut, layerOrder);
        entry.fullCss = { file: `${name}.full.css`, size: statSync(fullCssOut).size };
      }

      // Build pack manifest if present
      const packManifestSrc = join(packSrc, `${name}.pack.js`);
      if (existsSync(packManifestSrc)) {
        const out = join(outDir, `${name}.pack.js`);
        await esbuild.build({ ...JS_DEFAULTS, entryPoints: [packManifestSrc], outfile: out, logLevel: 'silent' });
        entry.packJs = { file: `${name}.pack.js`, size: statSync(out).size };
      }
    } else {
      // --- Aesthetic pack: {name}.theme.css, {name}.effects.css/js, {name}.components.js ---

      // Build individual CSS files
      for (const cssFile of ['theme', 'effects']) {
        const src = join(packSrc, `${name}.${cssFile}.css`);
        if (!existsSync(src)) continue;
        const out = join(outDir, `${name}.${cssFile}.css`);
        await esbuild.build({
          ...CSS_DEFAULTS,
          entryPoints: [src],
          outfile: out,
          logLevel: 'silent',
          loader: { '.woff2': 'copy', '.woff': 'copy', '.otf': 'copy', '.ttf': 'copy' },
          assetNames: `${name}/fonts/[name]`,
        });
        entry[cssFile + 'Css'] = { file: `${name}.${cssFile}.css`, size: statSync(out).size };
      }

      // Build individual JS files
      for (const jsFile of ['effects', 'components', 'core', 'resolve', 'atmosphere', 'bundle']) {
        const src = join(packSrc, `${name}.${jsFile}.js`);
        if (!existsSync(src)) continue;
        const out = join(outDir, `${name}.${jsFile}.js`);
        await esbuild.build({ ...JS_DEFAULTS, entryPoints: [src], outfile: out, logLevel: 'silent' });
        entry[jsFile + 'Js'] = { file: `${name}.${jsFile}.js`, size: statSync(out).size };
      }

      // Inline head snippet ({name}.head.js): a classic script a site pastes
      // into <head>, so no module format and no sourcemap comment.
      const headSrc = join(packSrc, `${name}.head.js`);
      if (existsSync(headSrc)) {
        const out = join(outDir, `${name}.head.js`);
        await esbuild.build({ ...JS_DEFAULTS, format: 'iife', sourcemap: false, entryPoints: [headSrc], outfile: out, logLevel: 'silent' });
        entry.headJs = { file: `${name}.head.js`, size: statSync(out).size };
      }

      // Build full CSS rollup (theme + effects concatenated) before prefixing
      // individual CSS files so the layer-order statement appears once at the top.
      const fullCssParts = ['theme', 'effects']
        .map(f => join(outDir, `${name}.${f}.css`))
        .filter(existsSync);
      if (fullCssParts.length) {
        const combined = fullCssParts.map(f => readFileSync(f, 'utf-8')).join('\n');
        const fullCssPath = join(outDir, `${name}.full.css`);
        writeFileSync(fullCssPath, combined);
        prefixLayerOrder(fullCssPath, layerOrder);
        entry.fullCss = { file: `${name}.full.css`, size: statSync(fullCssPath).size };
      }

      // Prefix individual pack CSS files so standalone imports (e.g. fonts-*.theme.css)
      // are order-safe when linked before vanilla-breeze.css.
      for (const cssFile of ['theme', 'effects']) {
        const out = join(outDir, `${name}.${cssFile}.css`);
        if (!existsSync(out)) continue;
        prefixLayerOrder(out, layerOrder);
        entry[cssFile + 'Css'] = { file: `${name}.${cssFile}.css`, size: statSync(out).size };
      }

      // Build full JS rollup (effects + components bundled together)
      const fullJsEntry = join(packSrc, `${name}.full.js`);
      const fullJsImports = ['effects', 'components', 'core']
        .map(f => join(packSrc, `${name}.${f}.js`))
        .filter(existsSync);
      if (fullJsImports.length) {
        const fullJsContent = fullJsImports.map(f => `import '${f}';`).join('\n');
        writeFileSync(fullJsEntry, fullJsContent);
        const fullJsOut = join(outDir, `${name}.full.js`);
        await esbuild.build({ ...JS_DEFAULTS, entryPoints: [fullJsEntry], outfile: fullJsOut, logLevel: 'silent', ignoreAnnotations: true });
        entry.fullJs = { file: `${name}.full.js`, size: statSync(fullJsOut).size };
        // Clean up temp file
        const { unlinkSync } = await import('fs');
        unlinkSync(fullJsEntry);
      }
    }

    // Copy font assets (both formats)
    const fontsDir = join(packSrc, 'fonts');
    if (existsSync(fontsDir)) {
      const fontsOutDir = join(outDir, name, 'fonts');
      mkdirSync(fontsOutDir, { recursive: true });
      cpSync(fontsDir, fontsOutDir, { recursive: true });
    }

    manifest[name] = entry;
  }

  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(`  ${packs.length} pack(s) → dist/cdn/packs/`);
  console.log(`  manifest.json written (${Object.keys(manifest).length} entries)`);
}

async function buildCDN() {
  console.log('Building CDN files with esbuild...\n');

  // --- Main bundles ---

  // Build main CSS bundle (all components, core themes only — decorative
  // themes load à la carte from /cdn/themes/*.css via <link> or ThemeLoader)
  await esbuild.build({
    ...CSS_DEFAULTS,
    entryPoints: [join(SRC, 'main.css')],
    outfile: join(CDN, 'vanilla-breeze.css'),
    logLevel: 'info',
  });
  fixAtPropertyLeadingZeros(join(CDN, 'vanilla-breeze.css'));

  // Build core CSS bundle (slim — core components only, no pack CSS). The
  // bundled personality + accessibility themes ride in both entries via
  // tokens/themes/index.css; decorative themes load à la carte from cdn/themes/.
  await esbuild.build({
    ...CSS_DEFAULTS,
    entryPoints: [join(SRC, 'main-core.css')],
    outfile: join(CDN, 'vanilla-breeze-core.css'),
    logLevel: 'info',
  });
  fixAtPropertyLeadingZeros(join(CDN, 'vanilla-breeze-core.css'));

  // OFL 1.1 requires the licence to travel with the self-hosted font files
  // esbuild emits to cdn/fonts/: Atkinson Hyperlegible, and every family
  // vendored into src/fonts/ by scripts/vendor-fonts.mjs.
  mkdirSync(join(CDN, 'fonts'), { recursive: true });
  const atkinsonLicence = join(SRC, 'tokens', 'themes', 'fonts', 'atkinson-hyperlegible-OFL.txt');
  if (existsSync(atkinsonLicence)) {
    cpSync(atkinsonLicence, join(CDN, 'fonts', 'atkinson-hyperlegible-OFL.txt'));
  }
  for (const f of readdirSync(join(SRC, 'fonts')).filter((f) => f.endsWith('-OFL.txt'))) {
    cpSync(join(SRC, 'fonts', f), join(CDN, 'fonts', f));
  }

  // Self-hosted Latin Modern Math. The core bundles' @font-face
  // (native-elements/math/styles.css) already makes esbuild emit
  // fonts/latinmodern-math.woff2; math-init also lazily injects the standalone
  // {cdn}/fonts/math-fonts.css, which points at the same file. Copy the face,
  // its stylesheet and the GUST Font License explicitly so all three always
  // travel together.
  mkdirSync(join(CDN, 'fonts'), { recursive: true });
  for (const target of [
    join('fonts', 'math-fonts.css'),
    join('fonts', 'latinmodern-math.woff2'),
    join('fonts', 'latinmodern-math-GUST-LICENSE.txt'),
  ]) {
    if (existsSync(join(SRC, target))) cpSync(join(SRC, target), join(CDN, target));
  }

  // Build charts CSS add-on
  const chartsPath = join(SRC, 'charts-standalone.css');
  if (existsSync(chartsPath)) {
    await esbuild.build({
      ...CSS_DEFAULTS,
      entryPoints: [chartsPath],
      outfile: join(CDN, 'vanilla-breeze-charts.css'),
      logLevel: 'info',
    });
    // Self-layered (web-components) standalone file: order-safe like themes.
    prefixLayerOrder(join(CDN, 'vanilla-breeze-charts.css'), layerOrderStatement());
  }

  // Build charts JS bundle (optional, includes SVC engine)
  const chartsJsPath = join(SRC, 'main-charts.js');
  if (existsSync(chartsJsPath)) {
    await esbuild.build({
      ...JS_DEFAULTS,
      entryPoints: [chartsJsPath],
      outfile: join(CDN, 'vanilla-breeze-charts.js'),
      logLevel: 'info',
      ignoreAnnotations: true,
    });
  }

  // Cross-document view transitions opt-in (never in the main bundles: it
  // turns on @view-transition for every navigation). Bundled so the
  // vt-keyframes.css it imports is inlined. Exported as
  // vanilla-breeze/view-transitions-css; served at /cdn/view-transitions.css.
  await esbuild.build({
    ...CSS_DEFAULTS,
    entryPoints: [join(SRC, 'utils', 'view-transitions.css')],
    outfile: join(CDN, 'view-transitions.css'),
    logLevel: 'info',
  });

  // Build dev CSS add-on
  const devCssPath = join(SRC, 'dev.css');
  if (existsSync(devCssPath)) {
    await esbuild.build({
      ...CSS_DEFAULTS,
      entryPoints: [devCssPath],
      outfile: join(CDN, 'vanilla-breeze-dev.css'),
      logLevel: 'info',
    });
  }

  // Build full JS bundle (backwards compat)
  await esbuild.build({
    ...JS_DEFAULTS,
    entryPoints: [join(SRC, 'main.js')],
    outfile: join(CDN, 'vanilla-breeze.js'),
    logLevel: 'info',
    ignoreAnnotations: true,
  });

  // Build core JS bundle (slim)
  const coreJsPath = join(SRC, 'main-core.js');
  if (existsSync(coreJsPath)) {
    await esbuild.build({
      ...JS_DEFAULTS,
      entryPoints: [coreJsPath],
      outfile: join(CDN, 'vanilla-breeze-core.js'),
      logLevel: 'info',
      ignoreAnnotations: true,
    });
  }

  // Build extras JS bundle
  const extrasJsPath = join(SRC, 'web-components', 'extras.js');
  if (existsSync(extrasJsPath)) {
    await esbuild.build({
      ...JS_DEFAULTS,
      entryPoints: [extrasJsPath],
      outfile: join(CDN, 'vanilla-breeze-extras.js'),
      logLevel: 'info',
      ignoreAnnotations: true,
    });
  }

  // Build docs-only external components bundle
  const docExtrasPath = join(SRC, 'doc-extras.js');
  if (existsSync(docExtrasPath)) {
    await esbuild.build({
      ...JS_DEFAULTS,
      entryPoints: [docExtrasPath],
      outfile: join(CDN, 'doc-extras.js'),
      logLevel: 'info',
      ignoreAnnotations: true,
    });
  }

  // Build dev JS add-on
  const devJsPath = join(SRC, 'dev.js');
  if (existsSync(devJsPath)) {
    await esbuild.build({
      ...JS_DEFAULTS,
      entryPoints: [devJsPath],
      outfile: join(CDN, 'vanilla-breeze-dev.js'),
      logLevel: 'info',
      ignoreAnnotations: true,
    });
  }

  // Build the form request module on its own. It is the rules of the form
  // submission contract (admin/specs/form-submission-v1.md) as pure
  // functions, it imports nothing, and another sender can take it without
  // the rest of the library: the package exports it as
  // "vanilla-breeze/form-request". The bundles above carry their own copy.
  await esbuild.build({
    ...JS_DEFAULTS,
    entryPoints: [join(SRC, 'lib', 'form-request.js')],
    outfile: join(CDN, 'form-request.js'),
    logLevel: 'info',
  });

  // Build Labs CSS bundle (experimental features)
  const labsCssPath = join(SRC, 'labs', 'labs.css');
  if (existsSync(labsCssPath)) {
    await esbuild.build({
      ...CSS_DEFAULTS,
      entryPoints: [labsCssPath],
      outfile: join(CDN, 'vanilla-breeze-labs.css'),
      logLevel: 'info',
    });
  }

  // Build Labs JS bundle (experimental features)
  const labsJsPath = join(SRC, 'labs', 'labs.js');
  if (existsSync(labsJsPath)) {
    await esbuild.build({
      ...JS_DEFAULTS,
      entryPoints: [labsJsPath],
      outfile: join(CDN, 'vanilla-breeze-labs.js'),
      logLevel: 'info',
    });
  }

  // Build Labs live page tuner (opt-in, dev-only — never bundled into main,
  // core, extras, or labs). Inlines vb-tune-meta.json at build time so the
  // standalone CDN/npm bundle works with zero runtime fetch.
  const tuneJsPath = join(SRC, 'labs', 'vb-tune.js');
  const tuneMetaPath = join(SRC, 'labs', 'vb-tune-meta.json');
  if (existsSync(tuneJsPath)) {
    const tuneMetaJson = existsSync(tuneMetaPath)
      ? JSON.stringify(JSON.parse(readFileSync(tuneMetaPath, 'utf-8')))
      : '{}';
    await esbuild.build({
      ...JS_DEFAULTS,
      entryPoints: [tuneJsPath],
      outfile: join(CDN, 'vanilla-breeze-tune.js'),
      logLevel: 'info',
      define: {
        ...JS_DEFAULTS.define,
        '__VB_TUNE_META__': tuneMetaJson,
      },
    });
  }

  // Build extended emoji dataset (opt-in, separate file). Shipped in the npm
  // package as `vanilla-breeze/emoji-extended`; it pushes into the shared
  // Symbol.for('vanilla-breeze.emoji-extended') registry that every bundled
  // copy of emoji-data.js reads, so it works with any entry point.
  const emojiExtPath = join(SRC, 'data', 'emoji-data-extended.js');
  if (existsSync(emojiExtPath)) {
    await esbuild.build({
      ...JS_DEFAULTS,
      entryPoints: [emojiExtPath],
      outfile: join(CDN, 'emoji-extended.js'),
      logLevel: 'info',
    });
  }

  // Build precache manifest for service worker
  const precacheManifest = [
    '/cdn/vanilla-breeze-core.css',
    '/cdn/vanilla-breeze-core.js',
    '/cdn/doc-extras.js',
    '/cdn/themes/manifest.json',
  ];

  // Build service worker (IIFE format, no sourcemap for SW)
  const swPath = join(SRC, 'sw.js');
  if (existsSync(swPath)) {
    await esbuild.build({
      entryPoints: [swPath],
      bundle: true,
      minify: true,
      format: 'iife',
      target: ['es2022'],
      legalComments: 'none',
      outfile: join(CDN, 'sw.js'),
      logLevel: 'info',
      define: {
        '__VB_VERSION__': JSON.stringify(VERSION),
        '__VB_PRECACHE__': JSON.stringify(precacheManifest),
      },
    });
  }

  // Build autoloader entry point
  const autoloadPath = join(SRC, 'main-autoload.js');
  if (existsSync(autoloadPath)) {
    await esbuild.build({
      ...JS_DEFAULTS,
      entryPoints: [autoloadPath],
      outfile: join(CDN, 'vanilla-breeze-autoload.js'),
      logLevel: 'info',
      ignoreAnnotations: true,
    });
  }

  // --- Copy icons to CDN ---
  const iconsDir = join(SRC, 'icons');
  if (existsSync(iconsDir)) {
    const iconsOut = join(CDN, 'icons');
    mkdirSync(iconsOut, { recursive: true });
    cpSync(iconsDir, iconsOut, { recursive: true });
    console.log('  icons/ → dist/cdn/icons/');
  }

  // --- Individual builds ---
  await buildThemes();
  await buildComponents();
  await buildPacks();

  // --- Size summary ---
  console.log(`\nCDN build complete (v${VERSION})`);
  console.log('─'.repeat(50));

  const coreBundles = ['vanilla-breeze-core.css', 'vanilla-breeze-core.js'];
  const mainBundles = ['vanilla-breeze.css', 'vanilla-breeze.js'];

  for (const [label, files] of [['Core', coreBundles], ['Main', mainBundles]]) {
    let rawTotal = 0;
    let gzipTotal = 0;
    for (const file of files) {
      const p = join(CDN, file);
      if (existsSync(p)) {
        const content = readFileSync(p);
        rawTotal += content.length;
        gzipTotal += gzipSync(content, { level: 9 }).length;
      }
    }
    console.log(`  ${label}: ${(rawTotal / 1024).toFixed(1)} KB raw, ${(gzipTotal / 1024).toFixed(1)} KB gzip`);
  }

  console.log('─'.repeat(50));
  console.log('  Files at: dist/cdn/');
}

buildCDN().catch(e => {
  console.error('CDN build failed:', e);
  process.exit(1);
});
