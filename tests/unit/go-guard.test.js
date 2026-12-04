// @ts-nocheck -- header-only request fakes
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { guard, preflight } from '../../functions/_lib/go/guard.js';
import { problem } from '../../functions/_lib/go/problem.js';

const req = (method, headers = {}) => ({ method, url: 'https://site.test/go/contact', headers: new Headers(headers) });
const LIST = { GO_ALLOWED_ORIGINS: 'https://app.example.com, https://two.example.com' };

describe('guard (server contract rule 2)', () => {
  const cases = [
    ['a safe method passes from anywhere', req('GET', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), {}, true],
    ['same-origin passes', req('POST', { 'sec-fetch-site': 'same-origin' }), {}, true],
    ['a request the user started directly (none) passes', req('POST', { 'sec-fetch-site': 'none' }), {}, true],
    ['cross-site is refused', req('POST', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), {}, false],
    ['same-site is refused', req('POST', { 'sec-fetch-site': 'same-site', origin: 'https://blog.site.test' }), {}, false],
    ['cross-site from a listed origin passes', req('POST', { 'sec-fetch-site': 'cross-site', origin: 'https://app.example.com' }), LIST, true],
    ['an unlisted origin is refused even with a list', req('POST', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), LIST, false],
    ['no Sec-Fetch-Site: an Origin with the same host passes', req('POST', { origin: 'https://site.test' }), {}, true],
    ['no Sec-Fetch-Site: another host is refused', req('POST', { origin: 'https://evil.test' }), {}, false],
    ['no Sec-Fetch-Site: an opaque origin is refused', req('POST', { origin: 'null' }), {}, false],
    ['neither header: not a browser, passes', req('POST'), {}, true],
  ];
  for (const [name, request, env, allowed] of cases) {
    it(name, () => assert.equal(guard(request, env).allowed, allowed));
  }

  it('a listed origin gets CORS headers naming it; same-origin gets none', () => {
    const listed = guard(req('POST', { 'sec-fetch-site': 'cross-site', origin: 'https://app.example.com' }), LIST);
    assert.deepEqual(listed.cors, { 'Access-Control-Allow-Origin': 'https://app.example.com', Vary: 'Origin' });
    assert.deepEqual(guard(req('POST', { 'sec-fetch-site': 'same-origin' }), LIST).cors, {});
  });
});

describe('preflight', () => {
  it('answers 204 with the origin and methods for a listed origin', () => {
    const res = preflight(req('OPTIONS', { origin: 'https://app.example.com' }), LIST, 'POST, OPTIONS');
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://app.example.com');
    assert.equal(res.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
    assert.equal(res.headers.get('access-control-allow-headers'), 'Content-Type');
    assert.equal(res.headers.get('vary'), 'Origin');
  });
  it('answers 403 with no CORS headers for any other origin', () => {
    const res = preflight(req('OPTIONS', { origin: 'https://evil.test' }), LIST, 'POST, OPTIONS');
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });
});

describe('problem', () => {
  it('builds an RFC 9457 response', async () => {
    const res = problem(422, 'Invalid form data', {
      detail: 'The message was not sent.',
      errors: [{ detail: 'Enter your name.', pointer: '#/name' }],
      headers: { Vary: 'Origin' },
    });
    assert.equal(res.status, 422);
    assert.equal(res.headers.get('content-type'), 'application/problem+json');
    assert.equal(res.headers.get('vary'), 'Origin');
    assert.deepEqual(await res.json(), {
      type: 'about:blank', title: 'Invalid form data', status: 422,
      detail: 'The message was not sent.',
      errors: [{ detail: 'Enter your name.', pointer: '#/name' }],
    });
  });
  it('leaves out detail and errors when they are not given', async () => {
    assert.deepEqual(await problem(503, 'Not configured').json(), { type: 'about:blank', title: 'Not configured', status: 503 });
  });
});
