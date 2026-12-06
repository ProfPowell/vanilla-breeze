// @ts-nocheck -- fake KV
/**
 * /go/newsletter: the two POST routes read a form however it was sent,
 * answer a navigation with a redirect or a page and a script with JSON,
 * refuse a post from another site, and say what is wrong with the fields
 * as RFC 9457 problems. Nothing under /go/newsletter is for every origin.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { subscribe, unsubscribe, preferences } from '../../functions/_lib/go/newsletter.js';
import * as subscribeRoute from '../../functions/go/newsletter/subscribe.js';
import * as unsubscribeRoute from '../../functions/go/newsletter/unsubscribe.js';
import * as preferencesRoute from '../../functions/go/newsletter/preferences.js';

const makeEnv = (extra = {}) => {
  const store = new Map();
  return { store, VB_KV: { async get(k, type) { const v = store.get(k) ?? null; return v && type === 'json' ? JSON.parse(v) : v; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } }, ...extra };
};
const SAME = { 'sec-fetch-site': 'same-origin' };
const NAVIGATION = { ...SAME, 'sec-fetch-mode': 'navigate', accept: 'text/html' };
const FOREIGN = { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' };
const url = (path) => `https://site.test/go/newsletter/${path}`;
const json = (path, body, headers = SAME) => new Request(url(path), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const form = (path, body, headers = NAVIGATION) => new Request(url(path), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body });
const saved = (env) => JSON.parse(env.store.get('newsletter:ada@example.com') ?? '[]');

let logged; let realError;
beforeEach(() => {
  logged = [];
  realError = console.error;
  console.error = (...args) => logged.push(args.join(' '));
});
afterEach(() => { console.error = realError; });

describe('/go/newsletter', () => {
  it('[F-Z2] a post from another site is refused and stores nothing', async () => {
    const env = makeEnv();
    const res = await subscribe(json('subscribe', { email: 'ada@example.com', lists: ['weekly-digest'] }, FOREIGN), env);
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(env.store.size, 0);
    // The same for a subscription someone else's page tries to take away.
    env.store.set('newsletter:ada@example.com', '["weekly-digest"]');
    const off = await unsubscribe(json('unsubscribe', { email: 'ada@example.com', lists: ['weekly-digest'] }, FOREIGN), env);
    assert.equal(off.status, 403);
    assert.deepEqual(saved(env), ['weekly-digest']);
  });

  it('a JSON client is answered as before, without the wildcard header', async () => {
    const env = makeEnv();
    const res = await subscribe(json('subscribe', { email: 'ada@example.com', lists: ['weekly-digest'] }), env);
    assert.deepEqual([res.status, await res.json()], [201, { status: 'subscribed', lists: ['weekly-digest'] }]);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const off = await unsubscribe(json('unsubscribe', { email: 'Ada@Example.com', lists: ['weekly-digest'] }), env);
    assert.deepEqual([off.status, await off.json()], [200, { status: 'unsubscribed', lists: ['weekly-digest'] }]);
    assert.equal(off.headers.get('access-control-allow-origin'), null);
    assert.equal(env.store.size, 0);
  });

  it('[F-Z1 F-Z3] a form post with repeated lists, one list, and a done page', async () => {
    const env = makeEnv({ NEWSLETTER_DONE_URL: '/newsletter/thanks/' });
    const res = await subscribe(form('subscribe', 'email=ada%40example.com&lists=weekly-digest&lists=release-notes'), env);
    assert.deepEqual([res.status, res.headers.get('location')], [303, '/newsletter/thanks/']);
    assert.deepEqual(saved(env), ['weekly-digest', 'release-notes']);

    const off = await unsubscribe(form('unsubscribe', 'email=ada%40example.com&lists=weekly-digest'), makeEnvFrom(env));
    assert.equal(off.status, 200);
    assert.match(await off.text(), /<h1>You are unsubscribed<\/h1>/);
    assert.deepEqual(saved(env), ['release-notes']);
  });

  it('[F-Z1] lists[] and multipart are read too, and a fetch that accepts HTML gets 204 with Location', async () => {
    const env = makeEnv({ NEWSLETTER_DONE_URL: '/newsletter/thanks/' });
    const fetched = { ...SAME, 'sec-fetch-mode': 'cors', accept: 'text/html, application/problem+json;q=0.9, application/json;q=0.8' };
    const res = await subscribe(form('subscribe', 'email=ada%40example.com&lists%5B%5D=weekly-digest&lists%5B%5D=security-alerts', fetched), env);
    assert.deepEqual([res.status, res.headers.get('location')], [204, '/newsletter/thanks/']);
    assert.deepEqual(saved(env), ['weekly-digest', 'security-alerts']);

    const body = new FormData();
    body.append('email', 'ada@example.com'); body.append('lists', 'release-notes');
    const multi = await subscribe(new Request(url('subscribe'), { method: 'POST', headers: NAVIGATION, body }), makeEnvFrom(env));
    assert.equal(multi.status, 200);
    assert.match(await multi.text(), /<h1>You are subscribed<\/h1>/);
    assert.deepEqual(saved(env), ['weekly-digest', 'security-alerts', 'release-notes']);
  });

  it('[F-Z4] a bad address and no list are 422 problems that name the field', async () => {
    const bad = await subscribe(json('subscribe', { email: 'nope', lists: ['weekly-digest'] }), makeEnv());
    assert.deepEqual([bad.status, (await bad.json()).errors], [422, [{ detail: 'Enter an email address like name@example.com.', pointer: '#/email' }]]);
    const none = await subscribe(json('subscribe', { email: 'ada@example.com' }), makeEnv());
    assert.deepEqual((await none.json()).errors, [{ detail: 'Choose at least one list.', pointer: '#/lists' }]);
    const both = await unsubscribe(json('unsubscribe', { lists: [] }), makeEnv());
    assert.deepEqual([both.status, (await both.json()).errors.map((e) => e.pointer)], [422, ['#/email', '#/lists']]);
  });

  it('[F-Z4] a list this site does not offer is not a subscription: the answer says so, and nothing is stored', async () => {
    const env = makeEnv();
    const res = await subscribe(json('subscribe', { email: 'ada@example.com', lists: ['no-such-list'] }), env);
    assert.deepEqual([res.status, (await res.json()).errors], [422, [{ detail: 'Choose at least one list.', pointer: '#/lists' }]]);
    assert.equal(env.store.size, 0);
    // One that it offers, beside one that it does not, is a subscription to the one.
    const mixed = await subscribe(json('subscribe', { email: 'ada@example.com', lists: ['no-such-list', 'weekly-digest'] }), env);
    assert.deepEqual([mixed.status, await mixed.json()], [201, { status: 'subscribed', lists: ['weekly-digest'] }]);
  });

  it('[F-Z4] a navigation gets a page that lists what is wrong, and one for a refusal', async () => {
    const wrong = await subscribe(form('subscribe', 'email=nope'), makeEnv());
    assert.deepEqual([wrong.status, wrong.headers.get('content-type')], [422, 'text/html; charset=utf-8']);
    const html = await wrong.text();
    assert.match(html, /Enter an email address like name@example\.com\./);
    assert.match(html, /Choose at least one list\./);
    const foreign = await subscribe(form('subscribe', 'email=ada%40example.com&lists=weekly-digest', { ...NAVIGATION, ...FOREIGN }), makeEnv());
    assert.deepEqual([foreign.status, foreign.headers.get('content-type')], [403, 'text/html; charset=utf-8']);
  });

  it('a body it cannot read, and fields that are not text, are answered as problems: never a 500, nothing stored', async () => {
    const env = makeEnv();
    for (const [status, request] of [
      [400, json('subscribe', '{not json')],
      [400, json('subscribe', '[]')],
      [413, json('subscribe', { email: 'ada@example.com', lists: ['weekly-digest'], pad: 'x'.repeat(40000) })],
      [422, json('subscribe', { email: { a: 1 }, lists: 'weekly-digest' })],
      [422, json('subscribe', { email: 'ada@example.com', lists: [{ a: 1 }, 7, null] })],
      [422, form('subscribe', 'email[x]=ada%40example.com&lists[a][b]=weekly-digest&__proto__[polluted]=1', SAME)],
    ]) {
      const res = await subscribe(request, env);
      assert.equal(res.status, status);
      assert.equal(res.headers.get('content-type'), 'application/problem+json');
    }
    assert.equal(env.store.size, 0);
    assert.equal(/** @type {any} */ ({}).polluted, undefined);
  });

  it('a listed origin may post and read, and is named in the answer; no other origin is', async () => {
    const env = makeEnv({ GO_ALLOWED_ORIGINS: 'https://app.example.com' });
    const listed = { 'sec-fetch-site': 'cross-site', origin: 'https://app.example.com' };
    const res = await subscribe(json('subscribe', { email: 'ada@example.com', lists: ['weekly-digest'] }, listed), env);
    assert.deepEqual([res.status, res.headers.get('access-control-allow-origin'), res.headers.get('vary')], [201, 'https://app.example.com', 'Origin']);
    const bad = await subscribe(json('subscribe', { email: 'nope' }, listed), env);
    assert.deepEqual([bad.status, bad.headers.get('access-control-allow-origin')], [422, 'https://app.example.com']);
    const read = await preferences(new Request(`${url('preferences')}?email=ada@example.com`, { headers: listed }), env);
    assert.deepEqual([read.status, read.headers.get('access-control-allow-origin')], [200, 'https://app.example.com']);
    assert.deepEqual((await read.json()).subscriptions, ['weekly-digest']);
  });

  it('preferences are not readable from every origin', async () => {
    const res = await preferences(new Request(`${url('preferences')}?email=ada@example.com`), makeEnv());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const other = await preferences(new Request(`${url('preferences')}?email=ada@example.com`, { headers: FOREIGN }), makeEnv());
    assert.equal(other.headers.get('access-control-allow-origin'), null);
    const missing = await preferences(new Request(url('preferences')), makeEnv());
    assert.deepEqual([missing.status, missing.headers.get('access-control-allow-origin')], [400, null]);
  });

  it('NEWSLETTER_DONE_URL is a path on this site, or it is not used', async () => {
    for (const done of ['https://evil.test/', '//evil.test/x', '/\\evil.test', 'thanks']) {
      const res = await subscribe(form('subscribe', 'email=ada%40example.com&lists=weekly-digest'), makeEnv({ NEWSLETTER_DONE_URL: done }));
      assert.deepEqual([res.status, res.headers.get('location')], [200, null], done);
    }
    assert.equal(logged.filter((line) => line.includes('NEWSLETTER_DONE_URL')).length, 4);
  });

  it('a done page named in another script is reached: the subscription is stored once and the browser is redirected', async () => {
    const env = makeEnv({ NEWSLETTER_DONE_URL: '/感謝/' });
    const res = await subscribe(form('subscribe', 'email=ada%40example.com&lists=weekly-digest'), env);
    assert.deepEqual([res.status, res.headers.get('location')], [303, '/%E6%84%9F%E8%AC%9D/']);
    assert.deepEqual(saved(env), ['weekly-digest']);
    assert.deepEqual(logged, []);
  });

  it('the two routes take a POST and nothing else: fields in the address of a GET change nothing', async () => {
    const env = makeEnv();
    env.store.set('newsletter:ada@example.com', '["weekly-digest"]');
    const query = 'email=ada%40example.com&lists=release-notes&lists=weekly-digest';
    for (const [handler, path] of [[subscribe, 'subscribe'], [unsubscribe, 'unsubscribe']]) {
      const get = await handler(new Request(`${url(path)}?${query}`, { headers: FOREIGN }), env);
      assert.deepEqual([get.status, get.headers.get('allow'), get.headers.get('access-control-allow-origin')], [405, 'POST', null], path);
      // Nor does a POST that asks to be read as another method.
      const asDelete = await handler(form(path, `${query}&_method=delete`, SAME), env);
      assert.deepEqual([asDelete.status, asDelete.headers.get('allow')], [405, 'POST'], path);
    }
    assert.deepEqual(saved(env), ['weekly-digest']);
  });

  it('its own page links back to where the form was posted from, when that is this site', async () => {
    const body = 'email=ada%40example.com&lists=weekly-digest';
    const own = await subscribe(form('subscribe', body, { ...NAVIGATION, referer: 'https://site.test/news/' }), makeEnv());
    assert.match(await own.text(), /<h1>You are subscribed<\/h1>[\s\S]*<a href="https:\/\/site\.test\/news\/">Return to the page you were on<\/a>/);
    const other = await unsubscribe(form('unsubscribe', body, { ...NAVIGATION, referer: 'https://evil.test/news/' }), makeEnv());
    assert.doesNotMatch(await other.text(), /<a /);
  });
});

describe('/go/newsletter: an address the storage cannot hold', () => {
  // Workers KV takes a key of at most 512 bytes and throws past that.
  const strictEnv = () => {
    const env = makeEnv();
    const check = (key) => { if (new TextEncoder().encode(key).length > 512) throw new Error('KV key too long'); };
    const { get, put } = env.VB_KV;
    env.VB_KV.get = async (key, type) => { check(key); return get(key, type); };
    env.VB_KV.put = async (key, value) => { check(key); return put(key, value); };
    env.VB_KV.delete = async (key) => { check(key); env.store.delete(key); };
    return env;
  };
  // 252 characters, so it passes as an address, and 732 bytes as a key.
  const LONG = `${'あ'.repeat(240)}@example.com`;

  it('is refused as too long, for both routes: a problem at the field, never a fault', async () => {
    for (const handler of [subscribe, unsubscribe]) {
      const env = strictEnv();
      const res = await handler(json(handler.name, { email: LONG, lists: ['weekly-digest'] }), env);
      assert.deepEqual([res.status, (await res.json()).errors], [422, [{ detail: 'That address is too long.', pointer: '#/email' }]]);
      assert.equal(env.store.size, 0);
    }
  });

  it('has no preferences: the read answers with none, and asks the storage nothing', async () => {
    for (const email of [LONG, 'x'.repeat(5000), 'not an address']) {
      const res = await preferences(new Request(`${url('preferences')}?email=${encodeURIComponent(email)}`), strictEnv());
      assert.equal(res.status, 200);
      assert.deepEqual((await res.json()).subscriptions, []);
    }
  });
});

describe('the deployed /go/newsletter routes', () => {
  const env = { GO_ALLOWED_ORIGINS: 'https://app.example.com' };
  const options = (path, origin) => new Request(url(path), { method: 'OPTIONS', headers: { origin } });

  it('answer a preflight for a listed origin only, with the methods of the route', () => {
    for (const [route, path, methods] of [[subscribeRoute, 'subscribe', 'POST, OPTIONS'], [unsubscribeRoute, 'unsubscribe', 'POST, OPTIONS'], [preferencesRoute, 'preferences', 'GET, OPTIONS']]) {
      const ok = route.onRequestOptions({ request: options(path, 'https://app.example.com'), env });
      assert.deepEqual([ok.status, ok.headers.get('access-control-allow-origin'), ok.headers.get('access-control-allow-methods')], [204, 'https://app.example.com', methods]);
      const no = route.onRequestOptions({ request: options(path, 'https://evil.test'), env });
      assert.deepEqual([no.status, no.headers.get('access-control-allow-origin')], [403, null]);
    }
  });

  it('are closed without storage, and say so to a visitor without the wildcard header or the operator\'s notes', async () => {
    const post = await subscribeRoute.onRequestPost({ request: form('subscribe', 'email=ada%40example.com&lists=weekly-digest'), env: {} });
    assert.deepEqual([post.status, post.headers.get('content-type'), post.headers.get('access-control-allow-origin')], [503, 'text/html; charset=utf-8', null]);
    const html = await post.text();
    assert.match(html, /The newsletter is not set up on this site\./);
    assert.doesNotMatch(html, /VB_KV|binding|README/);
    assert.ok(logged.some((line) => line.includes('VB_KV')), 'the operator is told why, in the log');

    const api = await unsubscribeRoute.onRequestPost({ request: json('unsubscribe', { email: 'ada@example.com', lists: ['weekly-digest'] }), env: {} });
    assert.deepEqual([api.status, api.headers.get('content-type'), api.headers.get('access-control-allow-origin')], [503, 'application/problem+json', null]);

    const read = await preferencesRoute.onRequestGet({ request: new Request(`${url('preferences')}?email=ada@example.com`), env: {} });
    assert.deepEqual([read.status, read.headers.get('access-control-allow-origin')], [503, null]);

    // Another site is refused before anything else is said.
    const foreign = await subscribeRoute.onRequestPost({ request: json('subscribe', { email: 'ada@example.com', lists: ['weekly-digest'] }, FOREIGN), env: {} });
    assert.equal(foreign.status, 403);
  });
});

/** The same store, with no done page set. */
function makeEnvFrom(env) {
  return { ...env, NEWSLETTER_DONE_URL: undefined };
}
