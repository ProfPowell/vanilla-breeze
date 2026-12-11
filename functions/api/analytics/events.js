/**
 * POST /api/analytics/events — buffered event queue.
 *
 * The Layer-4 sessionStorage buffer flushes batched events on visibility
 * change and pagehide. Each envelope in the batch is stored as a row in
 * `hits` (same table as direct Analytics.track() calls — keeps the event
 * catalog unified at query time).
 *
 * Body shape: `{ site, events: [envelope, envelope, ...] }`.
 * Response: 204 on success, 400 on malformed body, 413 on oversized body.
 */

import {
  getDB,
  sanitizePath,
  sanitizeTaxon,
  stringifyProps,
  readBoundedJson,
  MAX_EVENTS_BODY_BYTES,
  noContent,
} from '../../_lib/sanitize.js';

/**
 * Handle POST /api/analytics/events.
 *
 * @param {{ request: Request & { cf?: { country?: string } }, env: any, waitUntil: (p: Promise<unknown>) => void }} context
 * @returns {Promise<Response>}
 */
export async function onRequestPost({ request, env, waitUntil }) {
  const db = getDB(env);
  if (!db) return noContent();

  const parsed = await readBoundedJson(request, MAX_EVENTS_BODY_BYTES);
  if (!parsed.ok) {
    return new Response(null, { status: parsed.status });
  }

  const body = parsed.data;
  if (!body || typeof body !== 'object' || !Array.isArray(body.events) || body.events.length === 0) {
    return new Response(null, { status: 400 });
  }

  const siteId  = String(body.site ?? 'default').slice(0, 64);
  const country = request.cf?.country ?? 'XX';
  const now = Date.now();

  const stmt = db.prepare(
    `INSERT INTO hits
       (site_id, event_name, path, referrer, country, is_unique, props,
        persona, activity, topic, content, stage, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
  );

  const rows = body.events
    .slice(0, 50)
    .filter((e) => e && typeof e === 'object')
    .map((e) => {
      const tx = e.context && typeof e.context === 'object' ? e.context : {};
      const ts = typeof e.ts === 'number' && Number.isFinite(e.ts) ? e.ts : now;
      return stmt.bind(
        siteId,
        String(e.name ?? 'unknown').slice(0, 128),
        sanitizePath(e.path ?? '/'),
        typeof e.referrer === 'string' ? e.referrer.slice(0, 512) : '',
        country,
        stringifyProps(e.props),
        sanitizeTaxon(tx.persona),
        sanitizeTaxon(tx.activity),
        sanitizeTaxon(tx.topic),
        sanitizeTaxon(tx.content),
        sanitizeTaxon(tx.stage),
        ts,
      );
    });

  if (rows.length === 0) {
    return new Response(null, { status: 400 });
  }

  try {
    waitUntil(db.batch(rows));
  } catch (err) {
    console.error('[analytics/events] batch failed', err?.message ?? err);
  }
  return noContent();
}
