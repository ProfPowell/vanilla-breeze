# Analytics Ingest — Cloudflare Pages Functions

First-cut ingest + stats endpoints. Implements Phase 4 of
[`admin/plans/analytics/analytics-spec.md`](../../../admin/plans/analytics/analytics-spec.md)
against Cloudflare Pages Functions + D1.

## Endpoints

| Method | Path                      | File       | Purpose                                       |
| ------ | ------------------------- | ---------- | --------------------------------------------- |
| `POST` | `/api/analytics/hit`      | `hit.js`   | Page views and named `Analytics.track()` events |
| `POST` | `/api/analytics/click`    | `click.js` | Outbound link clicks (ping + beacon fallback) |
| `POST` | `/api/analytics/events`   | `events.js`| Batched events from the sessionStorage buffer |
| `GET`  | `/api/analytics/stats`    | `stats.js` | JSON aggregate for the dashboard              |
| `GET`  | `/api/analytics/popular`  | `popular.js` | Public most-visited list for `<popularity-index>` (`?window=24h\|7d\|30d&limit=1-50`) |

## Authentication (`functions/_middleware.js`)

Root [`functions/_middleware.js`](../../_middleware.js) enforces fail-closed authentication across protected analytics endpoints while preserving public beacons and `/go/*` handlers:

- **Public write-only analytics ingestion (no auth required):** `POST` (and `OPTIONS` preflight) to `/api/analytics/hit`, `/api/analytics/click`, and `/api/analytics/events`.
- **Public read-only popularity widget feed (no auth required):** `GET`, `HEAD`, and `OPTIONS` to `/api/analytics/popular`.
- **Authenticated admin routes:** `GET /api/analytics/stats` (and any other non-public `/api/analytics/*` route) require admin credentials.
- **`/go/*` service relay routes:** Passed through to their dedicated origin/CORS guard (`functions/_lib/go/guard.js`) and server-secret auth (`GO_EMAIL_SECRET`, see [`wrangler.toml`](../../../wrangler.toml)), with `Cache-Control: no-store` enforced on responses.

Configure at least one authentication mechanism via Cloudflare Pages secrets (`wrangler pages secret put ...` or Pages → Settings → Environment variables):

| Secret / Env Var | Purpose |
| ---------------- | ------- |
| `VB_ADMIN_TOKEN` | Bearer token accepted via `Authorization: Bearer <token>` |
| `VB_STATS_USER` + `VB_STATS_PASS` | HTTP Basic Auth credentials accepted via `Authorization: Basic ...` |

**Fail-closed behavior:** If neither `VB_ADMIN_TOKEN` nor both `VB_STATS_USER` and `VB_STATS_PASS` are configured, protected analytics endpoints return `503 Service Unavailable`. Missing or invalid credentials return `401 Unauthorized`. Comparisons use constant-time SHA-256 digest matching, and request paths are normalized (percent-decoding, backslash replacement, POSIX `.` / `..` resolution) before route classification.

## Payload limits

- `POST /api/analytics/hit`: max 8 KiB request body (`413` if exceeded)
- `POST /api/analytics/events`: max 64 KiB request body (`413` if exceeded; max 50 events per batch)
- `POST /api/analytics/click` (`application/json`): max 4 KiB request body (`413` if exceeded)
- `props` JSON on hits/events: capped at 4096 serialized UTF-8 bytes, max 32 keys, max depth 2, cycle-safe.

## One-time Cloudflare setup

These are manual steps — Claude can't do them for you.

1. **Create the D1 database:**
   ```bash
   npx wrangler d1 create vanilla-breeze-analytics
   ```
   Copy the `database_id` from the output.

2. **Paste the ID into [`wrangler.toml`](../../../wrangler.toml)** (the commented `database_id` line) so local `wrangler pages dev` works.

3. **Apply the schema migrations:**
   ```bash
   npx wrangler d1 migrations apply vanilla-breeze-analytics --remote
   # For local dev drop --remote and add --local
   ```
   The same command applies any later migrations. Re-running is safe —
   every statement is idempotent (`CREATE TABLE IF NOT EXISTS`, etc.).

4. **Bind the database in the Cloudflare dashboard:**
   - Pages → your project → **Settings** → **Functions** → **D1 database bindings**.
   - Variable name: either `DB` (short) or `vanilla_breeze_analytics` (descriptive — matches `wrangler.toml`). Functions accept either via the `getDB(env)` helper in `functions/_lib/sanitize.js`.
   - Database: `vanilla-breeze-analytics`.
   - Save and redeploy (push any commit or use the dashboard's "Retry deployment").

5. **Client transport.** The docs site's base layout (`site/src/includes/head.html`) already sets:

   ```html
   <script>
     window.vbAnalyticsConfig = {
       siteId: 'vb-docs',
       transport: 'beacon',
       endpoint: '/api/analytics',
     };
   </script>
   ```

   Change `transport` to `'console'` to log events to devtools instead, or `'disabled'` to turn analytics off entirely. Any site consuming the VB CDN can define `window.vbAnalyticsConfig` before `vanilla-breeze-core.js` loads to override the library defaults.

6. **Visit `/stats/`** to see the dashboard. Empty tables until beacons start arriving.

## Local development with Pages Functions

Caddy + `vb.test` serves the static site but does not execute Pages Functions. For local end-to-end testing:

```bash
# Build the site once:
npm run build

# Serve with Functions enabled:
npx wrangler pages dev site/dist/pages --d1=DB --local
```

The `--local` flag uses a SQLite file in `.wrangler/` for the D1 binding,
so you can validate ingest and stats without touching the production database.

## Schema

Migrations under `db/migrations/`. Tables:

- `hits` — page views and named events (one row per `Analytics.track()` call)
- `clicks` — outbound link clicks
- `daily_salts` — per-UTC-day rotating salt for the visitor hash
- `daily_uniques` — (day, hash) entries used as a race-safe unique counter. The `day` column lets the pruner drop yesterday's rows without touching today's.

## Cleanup

No separate cron Worker — each hit has a ~0.5% chance of triggering
`pruneOldData(env)` via `waitUntil`. That runs:

```sql
DELETE FROM daily_uniques WHERE day < <yesterday>;
DELETE FROM daily_salts   WHERE day < <7 days ago>;
```

At ≥200 hits/day the cleanup runs about once daily on average. Because
the DELETEs are idempotent, running more often is free — and running
less often is bounded by storage (one salt/day, one hash per unique
visitor/day). If you outgrow this, swap to a scheduled Worker that calls
the same `pruneOldData()` helper.

## Privacy contract

- IPs never written to D1 — they feed the daily hash and are discarded.
- The daily hash itself is written to `daily_uniques` just long enough to detect same-day repeats, then truncated at salt rotation.
- Geo uses `request.cf.country` (no MaxMind required).
- Event props are JSON-stringified verbatim — the client library scrubs raw user text (see `src/utils/analytics-init.js` — filter values become `{ hasValue, length }`).
