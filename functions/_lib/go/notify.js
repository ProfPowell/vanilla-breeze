/**
 * /go/notify/* — notification delivery and subscriptions.
 *
 * Storage layout (in env.VB_KV):
 *   msg:{id}                       Notification record
 *   sub:{id}                       Subscription record
 *   index:msgs                     JSON array of all message ids (for list)
 *   index:subs                     JSON array of all subscription ids
 *
 * For a real product you'd want an index per-user. This starter uses
 * a single global namespace for simplicity.
 *
 * The two lists (GET) are for every origin. The three routes that change
 * something (PATCH a message, POST and DELETE a subscription) are first
 * party: a request from another site is refused unless its origin is
 * listed in env.GO_ALLOWED_ORIGINS, and their answers name that origin or
 * none (form submission contract, server rule 2).
 */

import { json, err, readJson, newId, requireKV } from './shared.js';
import { guard } from './guard.js';
import bundledFeed from './feed-data.js';

/**
 * The checks every route that changes something starts with: the request
 * comes from this site (or a listed origin), and there is storage.
 *
 * @param {Request} request
 * @param {any} env
 * @returns {{ refused: Response, options?: undefined, cors?: undefined }
 *   | { refused: null, cors: Record<string, string>, options: { cors: false, headers: Record<string, string> } }}
 *   `cors` and `options` are what json() and err() take so that an answer
 *   names the caller's origin when it is listed, and no origin otherwise.
 */
function firstParty(request, env) {
  const access = guard(request, env);
  if (!access.allowed) {
    return { refused: err(403, 'forbidden', 'Requests from another site are not accepted.', { cors: false }) };
  }
  const options = { cors: /** @type {const} */ (false), headers: access.cors };
  const closed = requireKV(env, options);
  if (closed) return { refused: closed };
  return { refused: null, cors: access.cors, options };
}

/**
 * Release notes surfaced in the notification panel. feed-data.js is
 * regenerated from CHANGELOG.md on every build (scripts/build-feed.js), so
 * the newest releases appear without a manual KV write; hand-written KV
 * messages are merged in and win on a shared id. Read state lives in each
 * visitor's browser (notification-wc's VBStore), not here.
 */
const RELEASE_LIMIT = 3;

function releaseMessages() {
  return (bundledFeed.items ?? []).slice(0, RELEASE_LIMIT).map((r) => ({
    id: `release-${r.id}`,
    type: 'update',
    title: `Vanilla Breeze ${r.title} released`,
    body: r.body,
    url: r.url,
    date: r.date,
    read: false,
    dismissed: false,
    priority: 'normal',
  }));
}

/** KV messages plus release notes, newest first. */
async function allMessages(env) {
  const stored = await readMessages(env);
  const ids = new Set(stored.map((m) => m.id));
  const merged = [...stored, ...releaseMessages().filter((m) => !ids.has(m.id))];
  return merged.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

const MSG_INDEX = 'index:msgs';
const SUB_INDEX = 'index:subs';

async function readIndex(env, key) {
  const raw = await env.VB_KV.get(key, 'json');
  return Array.isArray(raw) ? raw : [];
}

async function writeIndex(env, key, ids) {
  await env.VB_KV.put(key, JSON.stringify(ids));
}

async function readMessages(env) {
  const ids = await readIndex(env, MSG_INDEX);
  const records = await Promise.all(ids.map(id => env.VB_KV.get(`msg:${id}`, 'json')));
  return records.filter(Boolean);
}

async function writeMessage(env, msg) {
  await env.VB_KV.put(`msg:${msg.id}`, JSON.stringify(msg));
  const ids = await readIndex(env, MSG_INDEX);
  if (!ids.includes(msg.id)) {
    ids.push(msg.id);
    await writeIndex(env, MSG_INDEX, ids);
  }
}

async function readSubscriptions(env) {
  const ids = await readIndex(env, SUB_INDEX);
  const records = await Promise.all(ids.map(id => env.VB_KV.get(`sub:${id}`, 'json')));
  return records.filter(Boolean);
}

// ── GET /go/notify/messages ────────────────────────────────────────

export async function listMessages(request, env) {
  const url = new URL(request.url);
  const since = url.searchParams.get('since');
  const type = url.searchParams.get('type');
  const unreadOnly = url.searchParams.get('unread') === 'true';
  const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') ?? 50)));

  const all = await allMessages(env);
  let items = all.filter(m => !m.dismissed);
  if (since) {
    const cutoff = Date.parse(since);
    if (!Number.isNaN(cutoff)) items = items.filter(m => Date.parse(m.date) > cutoff);
  }
  if (type) items = items.filter(m => m.type === type);
  if (unreadOnly) items = items.filter(m => !m.read);

  const total = all.filter(m => !m.dismissed).length;
  const unread = all.filter(m => !m.dismissed && !m.read).length;
  return json({ items: items.slice(0, limit), total, unread });
}

// ── PATCH /go/notify/messages/:id ──────────────────────────────────

export async function patchMessage(request, env, id) {
  const { refused, cors, options } = firstParty(request, env);
  if (refused) return refused;

  const body = await readJson(request);
  if (body === undefined) return err(400, 'invalid_input', 'Body must be valid JSON', options);

  const msg = await env.VB_KV.get(`msg:${id}`, 'json');
  if (!msg) {
    // Release notes aren't stored; acknowledge without persisting so a
    // client that PATCHes read state doesn't mark them read for everyone.
    if (releaseMessages().some((m) => m.id === id)) {
      return json({ id, read: body?.read === true, dismissed: body?.dismissed === true }, 200, cors, { cors: false });
    }
    return err(404, 'not_found', `Notification ${id} not found`, options);
  }

  if (typeof body?.read === 'boolean') msg.read = body.read;
  if (typeof body?.dismissed === 'boolean') msg.dismissed = body.dismissed;
  await writeMessage(env, msg);
  return json({ id: msg.id, read: msg.read, dismissed: msg.dismissed }, 200, cors, { cors: false });
}

// ── POST /go/notify/subscribe ──────────────────────────────────────

export async function createSubscription(request, env) {
  const { refused, cors, options } = firstParty(request, env);
  if (refused) return refused;

  const body = await readJson(request);
  if (body === undefined) return err(400, 'invalid_input', 'Body must be valid JSON', options);
  if (!body?.url || !body?.type) {
    return err(400, 'invalid_input', 'url and type are required', options);
  }

  const id = newId('sub');
  const sub = {
    id,
    url: body.url,
    type: body.type,
    notify: Array.isArray(body.notify) ? body.notify : ['panel'],
    email: typeof body.email === 'string' ? body.email : null,
    createdAt: new Date().toISOString(),
  };
  await env.VB_KV.put(`sub:${id}`, JSON.stringify(sub));
  const ids = await readIndex(env, SUB_INDEX);
  ids.push(id);
  await writeIndex(env, SUB_INDEX, ids);
  return json({ id, status: 'active' }, 201, cors, { cors: false });
}

// ── DELETE /go/notify/subscribe/:id ────────────────────────────────

export async function deleteSubscription(request, env, id) {
  const { refused, cors, options } = firstParty(request, env);
  if (refused) return refused;

  const sub = await env.VB_KV.get(`sub:${id}`, 'json');
  if (!sub) return err(404, 'not_found', `Subscription ${id} not found`, options);
  await env.VB_KV.delete(`sub:${id}`);
  const ids = (await readIndex(env, SUB_INDEX)).filter(x => x !== id);
  await writeIndex(env, SUB_INDEX, ids);
  return json({ status: 'removed' }, 200, cors, { cors: false });
}

// ── GET /go/notify/subscribe ───────────────────────────────────────

/**
 * The list is for every origin, so it holds what the contract shows and
 * no more. The address given with a subscription stays in storage, for
 * whoever sends the mail.
 */
export async function listSubscriptions(_request, env) {
  const subs = await readSubscriptions(env);
  return json({ subscriptions: subs.map(({ id, url, type, notify, createdAt }) => ({ id, url, type, notify, createdAt })) });
}

/**
 * Helper for cron jobs / admin scripts to seed a notification programmatically.
 * Not part of the contract; useful for hooking page-watch server-side checks
 * up to the message index.
 */
export async function pushNotification(env, partial) {
  const id = partial.id || newId('msg');
  const msg = {
    id,
    type: partial.type || 'update',
    title: partial.title || '',
    body: partial.body || '',
    url: partial.url || null,
    date: partial.date || new Date().toISOString(),
    read: false,
    dismissed: false,
    priority: partial.priority || 'normal',
    expires: partial.expires || null,
  };
  await writeMessage(env, msg);
  return msg;
}
