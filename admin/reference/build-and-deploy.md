# Build & Deploy Process

Two deploys live off this repo. Each is locked to a specific script or
workflow file — do not edit their build command outside of what's
committed here or drift will land on production silently.

## 1. Local dev (`vb.test`)

Caddy (homebrew `/opt/homebrew/etc/Caddyfile`) serves:

| Path      | Document root              |
|-----------|----------------------------|
| `/cdn/*`  | `dist/cdn/`                |
| `/src/*`  | repo root                  |
| `/*`      | `site/dist/pages/`         |

Build once with `npm run build`. `cd site && node scripts/setup-preview.js`
(the last step in `npm run build`) creates the symlinks that make demos
appear under `site/dist/pages/docs/`.

For an iteration loop while editing CSS/JS:

- **Source files (`src/**`)** are served directly — reload the browser.
- **`dist/cdn/**`** requires `npm run build:cdn` to rebundle.
- **Cook-authored HTML (`site/src/**`)** requires `cd site && npm run build`.
- **Full matching of prod layout** — run `npm run build`.

## 2. Cloudflare Pages (`vanilla-breeze.com`)

The CF Pages project is connected to this git repo. **Build command is
`./scripts/cf-pages-build.sh`.** Output directory is `site/dist/pages`
(matches `wrangler.toml` → `pages_build_output_dir`). If the dashboard
shows a different build command, update it — do not edit the script
behaviour in the dashboard.

### Production deploys wait for green CI

Cloudflare's **production branch is `production`**, not `main`
(dashboard: Workers & Pages → vanilla-breeze → Settings → Builds &
deployments → Production branch). Every other branch, `main` included,
builds as a preview deployment, so `main` is always viewable at
`https://main.vanilla-breeze.pages.dev` before it is live.

Nobody pushes `production` by hand. The `promote` job in
`.github/workflows/ci.yml` runs after `quality-gate` passes on a push to
`main` and fast-forwards `production` to that commit; Cloudflare then
builds production from it. A red gate means production stays where it
was. Pushing to `main` means "ship once CI is green" (about 10 minutes),
not "ship now".

- **Older run finishing late:** if `production` already contains the
  commit, promote skips with a notice.
- **Diverged `production`:** promote fails loudly rather than overwrite it.
- **Rollback:** point `production` at an earlier `main` commit:
  `git push --force-with-lease origin <good-sha>:production`. The next
  green `main` push fast-forwards it again (it is still an ancestor).
- **Urgent fix that can't wait for CI:** push the fix to `main`, then fast
  -forward `production` by hand (`git push origin main:production`).
  Use sparingly; it skips the gate.

`scripts/cf-pages-build.sh` runs the full chain:

1. `npm ci` (+ `cd site && npm ci`)
2. `npm run build:api` — api manifest
3. `npm run build:feed` — CHANGELOG → JSON feed
4. `npm run build:cdn` — CSS + JS bundles → `dist/cdn/`
5. `npm run build:demos` — copy demos with path rewrites → `dist/demos/`
6. `cd site && npm run build` — Cook SSG → `site/dist/pages/docs/**`
7. `npm run build:site-assets`:
   - copies `dist/cdn/*` → `site/dist/pages/cdn/`
   - copies `src/**` → `site/dist/pages/src/` (for demos referencing `/src/...`)
   - copies `dist/demos/*` → `site/dist/pages/docs/{snippets,examples,patterns,alpenglow}/...`
   - `generate-sitemap.js` writes `site/dist/pages/sitemap.xml`

Skipping step 7 is why `/docs/alpenglow/` returned the home page on
production while it worked locally — alpenglow lives in `demos/alpenglow/`
and is only placed into the deploy tree by `build:site-assets`.

### Production environment variables & secrets

Cloudflare Pages Functions and page-signing scripts **fail closed** when
required security configuration is absent. Configure these in the Cloudflare
Pages dashboard (Settings → Variables and Secrets) or with
`wrangler pages secret put <NAME>`:

| Variable | Consumer | Required? | Purpose & fail-closed behavior |
|----------|----------|-----------|--------------------------------|
| `VB_ADMIN_TOKEN` | `functions/_middleware.js` | Required for `/api/analytics/stats` (unless Basic Auth set) | Bearer token (`Authorization: Bearer <token>`) protecting `/api/analytics/stats` (and any non-public `/api/analytics/*` route). Public write-only analytics ingestion (`POST`/`OPTIONS` `/api/analytics/{hit,events,click}`) and the public popularity feed (`GET`/`HEAD`/`OPTIONS` `/api/analytics/popular`) stay unauthenticated, and `/go/*` passes through to its own `guard.js` & `GO_EMAIL_SECRET` contract (with `Cache-Control: no-store`). Compared in constant time via SHA-256. **If neither `VB_ADMIN_TOKEN` nor `VB_STATS_USER`+`VB_STATS_PASS` is set, protected `/api/analytics/*` routes return `503 Service Unavailable`.** |
| `VB_STATS_USER` + `VB_STATS_PASS` | `functions/_middleware.js` | Optional alternative (or alongside `VB_ADMIN_TOKEN`) | HTTP Basic Auth credentials for the same protected `/api/analytics/*` routes. Both variables must be non-empty for Basic Auth to be active. Protected responses always emit `Cache-Control: no-store`. |
| `GO_EMAIL_SECRET` | `functions/_lib/go/email.js` | Required for `POST /go/email` | Server-only Bearer token (`Authorization: Bearer <secret>`, minimum 16 characters) authorizing internal server-to-server mail sends. Compared in constant time via SHA-256. Sends no CORS headers and rejects `OPTIONS` with `405`. **Fails closed with `401 unauthorized` if unset or shorter than 16 characters.** (Live mail delivery also requires `RESEND_API_KEY` + `RESEND_FROM`, or explicit `GO_EMAIL_RECORD_ONLY=1` for staging audit-only mode; otherwise returns `503 service_unavailable`.) |
| `GO_ALLOWED_ORIGINS` | `functions/_lib/go/guard.js` | Optional (cross-origin `/go/*` clients) | Comma-separated list of allowed HTTP(S) origins (e.g., `https://vanilla-breeze.com,https://staging.vanilla-breeze.com`) for cross-site requests to `/go/contact`, `/go/newsletter/*`, and `/go/notify/*`. Empty by default (first-party / same-origin only); malformed entries and `null` are ignored, and unlisted cross-site browser requests are refused. |
| `CONTACT_TO` | `functions/_lib/go/contact.js` | Required for `POST /go/contact` | Server-owned recipient address for public contact form submissions (never accepted from client payloads). **Fails closed with `503` if unset or if no mail transport (`RESEND_API_KEY`+`RESEND_FROM` or `GO_EMAIL_RECORD_ONLY=1`) is configured.** |
| `VB_PRIVATE_KEY_JWK` | `scripts/sign-pages.js` | Required in CI / CF Pages when signing pages | Accepts either an inline ECDSA P-256 JWK JSON string (recommended for Cloudflare Pages Secrets — detected when the trimmed value starts with `{`) or a file path to a production JWK private key file used to sign `[data-signable]` HTML pages (`vb:hash`, `vb:signature`, `vb:signature-algorithm`, `<link rel="author-key">`). **When `CF_PAGES=1` or `CI=true`, `sign-pages.js` exits non-zero if unset, malformed, or carrying demo key metadata (unless `VB_ALLOW_DEMO_KEY=1`).** Local dev falls back to `scripts/demo-keys/vb-release-demo.private.jwk`. |
| `VB_ALLOW_DEMO_KEY` | `scripts/sign-pages.js` | Required (`1`) in Cloudflare Pages **Preview** (unless a preview key is set) | Set `VB_ALLOW_DEMO_KEY=1` in the **Preview** environment only so `main` and PR preview builds fall back to the committed public demo key without exposing `VB_PRIVATE_KEY_JWK`. Also set on GitHub Actions CI build steps. Never enable in Production. |

#### Preview vs. Production page signing

Because `production` is the Cloudflare Pages Production branch and every other
branch (`main` and PRs included) builds as a **Preview** deployment, Cloudflare
sets `CF_PAGES=1` in **both** environments — while `wrangler pages secret put`
writes **Production** secrets only. Without preview configuration, `main` and PR
preview builds fail closed in `scripts/sign-pages.js`:

- **Production:** Provision `VB_PRIVATE_KEY_JWK` via `npm run setup:cf-secrets`
  (or `npx wrangler pages secret put VB_PRIVATE_KEY_JWK`). Leave
  `VB_ALLOW_DEMO_KEY` unset so production never silently falls back to the demo
  key.
- **Preview:** Set `VB_ALLOW_DEMO_KEY=1` as a plain environment variable scoped
  to **Preview** only at **Cloudflare Dashboard → Workers & Pages →
  `vanilla-breeze` → Settings → Variables and Secrets → Preview**.
- **GitHub Actions CI:** `.github/workflows/ci.yml` sets `VB_ALLOW_DEMO_KEY: '1'`
  on its build steps because CI artifacts are never deployed.

```sh
# Guided interactive setup (generates P-256 JWK keypair & pipes secrets via stdin)
npm run setup:cf-secrets
npm run setup:cf-secrets -- --dry-run

# Or provision individual secrets directly via Wrangler
npx wrangler pages secret put VB_ADMIN_TOKEN
npx wrangler pages secret put GO_EMAIL_SECRET
npx wrangler pages secret put CONTACT_TO
```

## Retired: GitHub Pages mirror

`profpowell.github.io/vanilla-breeze` was a sub-path mirror deployed by the
old `deploy.yml` workflow with a `build:fix-paths` URL rewrite. It was
retired in September 2026: it broke visibly on GitHub whenever a gate
failed, while Cloudflare kept serving the real site, and it leaked into
`site.url` (canonical + `og:url` on vanilla-breeze.com itself). The
workflow is now `.github/workflows/ci.yml` — quality gate and reports
only, no deploy. Public references (README, `package.json` homepage,
`site/data/site.js`) point at `https://vanilla-breeze.com`. The Pages site
itself now serves only `.github/pages-redirect/` — an `index.html` and a
`404.html` that forward any old deep link to the same path on
vanilla-breeze.com — published by `.github/workflows/pages-redirect.yml`
whenever that folder changes.

## Caching strategy

`_headers` at repo root → copied to `site/dist/pages/_headers` by
`assemble-site.js` → applied by Cloudflare on every response.

- `/cdn/vanilla-breeze*.{css,js}` and friends: `max-age=60,
  stale-while-revalidate=3600` — a new deploy lands for users within
  ~1 min; worst-case stale serve bounded at 1h.
- `/cdn/sw.js`: `max-age=0, must-revalidate` — SW never served stale.
- HTML: `max-age=0, must-revalidate`.
- Fonts, icons: long-cache / immutable.

## Service worker

Opt-in per page via `<meta name="vb-service-worker" content="true">`.
Registers `/cdn/sw.js`. `CACHE_NAME` is `vb-${__VB_VERSION__}` where the
version is built from `pkg.version` + the build timestamp (set in
`scripts/build-cdn.js`). That means every deploy yields a unique cache
name; on `activate`, the SW deletes any `vb-*` cache that doesn't match
current — so stale CSS/JS is evicted automatically on first page load
after a new deploy.

### If a user reports "my old CSS is stuck"

1. Run `npm run audit:deploy` to prove whether prod actually has the fix
   (matches local hash). If it does, the issue is client cache.
2. Have the user hard-reload (Cmd-Shift-R). That bypasses the SW for
   navigation assets.
3. If still stuck: DevTools → Application → Service Workers → Unregister.
   Next page load will install the new versioned SW and evict old caches.

## Audit script

`npm run audit:deploy` fetches a list of critical assets from
`SITE_URL` (default `https://vanilla-breeze.com`) and compares their
sha256 against the local `site/dist/pages/*`. If every hash matches,
prod === local. A mismatch means either CF's build didn't run the full
chain, the edge cache is stale, or source/dist has diverged locally
without a rebuild.

```sh
npm run audit:deploy
# or a staging URL:
SITE_URL=https://staging.vanilla-breeze.com npm run audit:deploy
```

Add new assets to the `ASSETS` list in
`scripts/audit-deploy-parity.js` whenever a new deploy-drift class
surfaces.
