// @ts-nocheck -- fake KV/env objects intentionally diverge from Workers types
/**
 * /go/notify/messages merges the newest changelog releases (feed-data.js,
 * regenerated from CHANGELOG.md on every build) with hand-written KV
 * messages, newest first. Before, the panel showed only KV messages, so
 * the site's bell sat on an April "Welcome" note through several releases.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { listMessages, patchMessage, createSubscription, deleteSubscription, listSubscriptions } from '../../functions/_lib/go/notify.js';
import bundledFeed from '../../functions/_lib/go/feed-data.js';
import * as messageRoute from '../../functions/go/notify/messages/[id].js';
import * as subscribeRoute from '../../functions/go/notify/subscribe/index.js';
import * as subscriptionRoute from '../../functions/go/notify/subscribe/[id].js';

function fakeEnv(messages = []) {
  const store = new Map();
  store.set('index:msgs', JSON.stringify(messages.map((m) => m.id)));
  for (const m of messages) store.set(`msg:${m.id}`, JSON.stringify(m));
  return {
    VB_KV: {
      async get(key, type) {
        const v = store.get(key);
        if (v == null) return null;
        return type === 'json' ? JSON.parse(v) : v;
      },
      async put(key, value) { store.set(key, value); },
      async delete(key) { store.delete(key); },
    },
  };
}

const list = async (env, qs = '') => (await listMessages(new Request(`https://x.test/go/notify/messages${qs}`), env)).json();

describe('/go/notify/messages', () => {
  it('serves the newest releases even when KV is empty', async () => {
    const body = await list(fakeEnv());
    const latest = bundledFeed.items[0];
    assert.equal(body.items[0].id, `release-${latest.id}`);
    assert.equal(body.items[0].url, latest.url);
    assert.ok(body.items.length >= 1 && body.items.length <= 3);
    assert.equal(body.unread, body.items.length);
  });

  it('sorts KV messages and releases together, newest first', async () => {
    const env = fakeEnv([
      { id: 'old', type: 'update', title: 'Old', body: '', date: '2020-01-01T00:00:00Z', read: false, dismissed: false },
      { id: 'future', type: 'alert', title: 'Maintenance', body: '', date: '2999-01-01T00:00:00Z', read: false, dismissed: false },
    ]);
    const body = await list(env);
    assert.equal(body.items[0].id, 'future');
    assert.equal(body.items.at(-1).id, 'old');
    const dates = body.items.map((m) => Date.parse(m.date));
    assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
  });

  it('a KV message with a release id overrides the generated one', async () => {
    const id = `release-${bundledFeed.items[0].id}`;
    const env = fakeEnv([{ id, type: 'update', title: 'Custom', body: '', date: bundledFeed.items[0].date, read: false, dismissed: true }]);
    const body = await list(env);
    assert.ok(!body.items.some((m) => m.id === id), 'dismissed KV override hides the release');
  });

  it('PATCH on a release acknowledges without storing global read state', async () => {
    const env = fakeEnv();
    const id = `release-${bundledFeed.items[0].id}`;
    const res = await patchMessage(new Request('https://x.test', { method: 'PATCH', body: JSON.stringify({ read: true }) }), env, id);
    assert.equal(res.status, 200);
    assert.equal(await env.VB_KV.get(`msg:${id}`), null);
    assert.equal((await list(env)).items[0].read, false);
  });
});

describe('/go/notify: the routes that change something are first party', () => {
  const SAME = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
  const FOREIGN = { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test', 'content-type': 'application/json' };
  const LISTED = { 'sec-fetch-site': 'cross-site', origin: 'https://app.example.com', 'content-type': 'application/json' };
  const MESSAGE = { id: 'm1', type: 'update', title: 'Hello', body: '', date: '2026-01-01T00:00:00Z', read: false, dismissed: false };
  const patch = (headers, body = { read: true }) => new Request('https://x.test/go/notify/messages/m1', { method: 'PATCH', headers, body: JSON.stringify(body) });
  const create = (headers, body = { url: 'https://x.test/page', type: 'page' }) => new Request('https://x.test/go/notify/subscribe', { method: 'POST', headers, body: JSON.stringify(body) });
  const remove = (headers, id) => new Request(`https://x.test/go/notify/subscribe/${id}`, { method: 'DELETE', headers });
  const subscriptions = async (env) => (await (await listSubscriptions(new Request('https://x.test/go/notify/subscribe'), env)).json()).subscriptions;

  it('[F-Z2] a request from another site is refused, in the /go envelope, and changes nothing', async () => {
    const env = fakeEnv([MESSAGE]);
    const created = await (await createSubscription(create(SAME), env)).json();

    for (const res of [
      await patchMessage(patch(FOREIGN), env, 'm1'),
      await createSubscription(create(FOREIGN), env),
      await deleteSubscription(remove(FOREIGN, created.id), env, created.id),
    ]) {
      assert.equal(res.status, 403);
      assert.equal(res.headers.get('access-control-allow-origin'), null);
      assert.deepEqual(await res.json(), { error: 'forbidden', message: 'Requests from another site are not accepted.', status: 403 });
    }
    assert.equal((await env.VB_KV.get('msg:m1', 'json')).read, false);
    assert.deepEqual((await subscriptions(env)).map((s) => s.id), [created.id]);
  });

  it('the page\'s own requests work as before, and their answers are not for every origin', async () => {
    const env = fakeEnv([MESSAGE]);
    const patched = await patchMessage(patch(SAME), env, 'm1');
    assert.deepEqual([patched.status, await patched.json(), patched.headers.get('access-control-allow-origin')], [200, { id: 'm1', read: true, dismissed: false }, null]);

    const created = await createSubscription(create(SAME), env);
    const { id, status } = await created.json();
    assert.deepEqual([created.status, status, created.headers.get('access-control-allow-origin')], [201, 'active', null]);

    const removed = await deleteSubscription(remove(SAME, id), env, id);
    assert.deepEqual([removed.status, await removed.json(), removed.headers.get('access-control-allow-origin')], [200, { status: 'removed' }, null]);

    // Their errors too.
    const missing = await patchMessage(patch(SAME), env, 'nope');
    assert.deepEqual([missing.status, missing.headers.get('access-control-allow-origin')], [404, null]);
    const bad = await createSubscription(create(SAME, {}), env);
    assert.deepEqual([bad.status, bad.headers.get('access-control-allow-origin')], [400, null]);
  });

  it('a listed origin may change things, and is named in the answer', async () => {
    const env = { ...fakeEnv([MESSAGE]), GO_ALLOWED_ORIGINS: 'https://app.example.com' };
    const patched = await patchMessage(patch(LISTED), env, 'm1');
    assert.deepEqual([patched.status, patched.headers.get('access-control-allow-origin')], [200, 'https://app.example.com']);
  });

  it('the lists are still for every origin', async () => {
    const env = fakeEnv([MESSAGE]);
    const messages = await listMessages(new Request('https://x.test/go/notify/messages', { headers: { origin: 'https://evil.test' } }), env);
    assert.equal(messages.headers.get('access-control-allow-origin'), '*');
    const subs = await listSubscriptions(new Request('https://x.test/go/notify/subscribe'), env);
    assert.equal(subs.headers.get('access-control-allow-origin'), '*');
  });

  it('the list of subscriptions is for every origin, so it leaves out the address given with one', async () => {
    const env = fakeEnv();
    const { id } = await (await createSubscription(create(SAME, { url: 'https://x.test/page', type: 'page', notify: ['email'], email: 'ada@example.com' }), env)).json();
    const text = await (await listSubscriptions(new Request('https://x.test/go/notify/subscribe'), env)).text();
    assert.ok(!text.includes('ada@example.com'), text);
    const [listed] = JSON.parse(text).subscriptions;
    assert.deepEqual(Object.keys(listed).sort(), ['createdAt', 'id', 'notify', 'type', 'url']);
    assert.deepEqual([listed.id, listed.url, listed.type, listed.notify], [id, 'https://x.test/page', 'page', ['email']]);
    // It is kept, for whoever sends the mail.
    assert.equal((await env.VB_KV.get(`sub:${id}`, 'json')).email, 'ada@example.com');
  });

  it('a preflight that asks about the list is answered for every origin; one that asks about creating a subscription is not', () => {
    const env = { GO_ALLOWED_ORIGINS: 'https://app.example.com' };
    const asks = (origin, method) => subscribeRoute.onRequestOptions({
      request: new Request('https://x.test/go/notify/subscribe', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': method } }), env });
    const read = asks('https://evil.test', 'GET');
    assert.deepEqual([read.status, read.headers.get('access-control-allow-origin'), read.headers.get('access-control-allow-methods')], [204, '*', 'GET, OPTIONS']);
    assert.equal(asks('https://evil.test', 'POST').status, 403);
    const listed = asks('https://app.example.com', 'POST');
    assert.deepEqual([listed.status, listed.headers.get('access-control-allow-origin')], [204, 'https://app.example.com']);
  });

  it('the deployed routes answer a preflight for a listed origin only, and are closed without storage', async () => {
    const env = { GO_ALLOWED_ORIGINS: 'https://app.example.com' };
    const options = (origin) => new Request('https://x.test/go/notify/x', { method: 'OPTIONS', headers: { origin } });
    for (const [route, methods] of [[messageRoute, 'PATCH, OPTIONS'], [subscribeRoute, 'GET, POST, OPTIONS'], [subscriptionRoute, 'DELETE, OPTIONS']]) {
      const ok = route.onRequestOptions({ request: options('https://app.example.com'), env });
      assert.deepEqual([ok.status, ok.headers.get('access-control-allow-origin'), ok.headers.get('access-control-allow-methods')], [204, 'https://app.example.com', methods]);
      assert.equal(route.onRequestOptions({ request: options('https://evil.test'), env }).status, 403);
    }
    const closed = await messageRoute.onRequestPatch({ request: patch(SAME), env: {}, params: { id: 'm1' } });
    assert.deepEqual([closed.status, closed.headers.get('access-control-allow-origin')], [503, null]);
    const refused = await subscribeRoute.onRequestPost({ request: create(FOREIGN), env: {} });
    assert.equal(refused.status, 403);
  });
});
