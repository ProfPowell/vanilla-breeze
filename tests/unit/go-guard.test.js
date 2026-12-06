// @ts-nocheck -- header-only request fakes
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { guard, preflight } from '../../functions/_lib/go/guard.js';
import { problem } from '../../functions/_lib/go/problem.js';

const req = (method, headers = {}) => ({ method, url: 'https://site.test/go/contact', headers: new Headers(headers) });
const LIST = { GO_ALLOWED_ORIGINS: 'https://app.example.com, https://two.example.com' };

describe('[F-Z2] guard (server contract rule 2)', () => {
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

  it('a safe request can be read by a listed origin, which the answer names; it names no other origin', () => {
    const listed = guard(req('GET', { 'sec-fetch-site': 'cross-site', origin: 'https://app.example.com' }), LIST);
    assert.deepEqual(listed, { allowed: true, cors: { 'Access-Control-Allow-Origin': 'https://app.example.com', Vary: 'Origin' } });
    assert.deepEqual(guard(req('GET', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), LIST), { allowed: true, cors: {} });
    assert.deepEqual(guard(req('GET', { 'sec-fetch-site': 'same-origin' }), LIST), { allowed: true, cors: {} });
    assert.deepEqual(guard(req('GET'), LIST), { allowed: true, cors: {} });
  });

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
    assert.equal(res.headers.get('access-control-allow-headers'), 'Content-Type, Authorization');
    assert.equal(res.headers.get('vary'), 'Origin');
  });
  // A service client sends the headers a site configured (VB.service.configure),
  // and a form may promote one (data-header). A listed origin is trusted to
  // call, so it may send what it asks to send.
  it('lets a listed origin send the headers it asks about, with the two a service client always may', () => {
    const asks = (headers) => preflight(
      req('OPTIONS', { origin: 'https://app.example.com', ...(headers === undefined ? {} : { 'access-control-request-headers': headers }) }), LIST, 'POST, OPTIONS',
    ).headers.get('access-control-allow-headers');
    assert.equal(asks(undefined), 'Content-Type, Authorization');
    assert.equal(asks('content-type'), 'Content-Type, Authorization');
    assert.equal(asks('authorization, x-csrf-token,  X-Tenant'), 'Content-Type, Authorization, x-csrf-token, X-Tenant');
    // Only names that can be header names are repeated.
    assert.equal(asks('x-ok, bad header, x-also-ok, "quoted", , x-ok'), 'Content-Type, Authorization, x-ok, x-also-ok');
    // Another origin is told nothing, whatever it asks.
    const other = preflight(req('OPTIONS', { origin: 'https://evil.test', 'access-control-request-headers': 'authorization' }), LIST, 'POST, OPTIONS');
    assert.deepEqual([other.status, other.headers.get('access-control-allow-headers')], [403, null]);
  });
  it('answers 403 with no CORS headers for any other origin', () => {
    const res = preflight(req('OPTIONS', { origin: 'https://evil.test' }), LIST, 'POST, OPTIONS');
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });

  // One path can hold a list anyone may read (GET) and a route that changes
  // something (POST). A preflight says which of them it asks about.
  describe('on a path with a method that is for every origin', () => {
    const asks = (method, origin = 'https://evil.test') => preflight(
      req('OPTIONS', { origin, ...(method ? { 'access-control-request-method': method } : {}) }), LIST, 'GET, POST, OPTIONS', 'GET');

    it('answers every origin when the preflight asks about that method', () => {
      const res = asks('GET');
      assert.equal(res.status, 204);
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      assert.equal(res.headers.get('access-control-allow-methods'), 'GET, OPTIONS');
      assert.equal(res.headers.get('access-control-allow-headers'), 'Content-Type, Authorization');
      const more = preflight(req('OPTIONS', { origin: 'https://evil.test', 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-tenant' }), LIST, 'GET, POST, OPTIONS', 'GET');
      assert.equal(more.headers.get('access-control-allow-headers'), 'Content-Type, Authorization, x-tenant');
    });
    it('answers only a listed origin when it asks about any other method, or about none', () => {
      for (const method of ['POST', 'DELETE', 'GETX', '']) {
        const res = asks(method);
        assert.deepEqual([res.status, res.headers.get('access-control-allow-origin')], [403, null], `asked about "${method}"`);
      }
      const listed = asks('POST', 'https://app.example.com');
      assert.deepEqual([listed.status, listed.headers.get('access-control-allow-origin'), listed.headers.get('access-control-allow-methods')],
        [204, 'https://app.example.com', 'GET, POST, OPTIONS']);
    });
    it('a path with no such method answers a preflight about GET as about any other', () => {
      const res = preflight(req('OPTIONS', { origin: 'https://evil.test', 'access-control-request-method': 'GET' }), LIST, 'GET, OPTIONS');
      assert.deepEqual([res.status, res.headers.get('access-control-allow-origin')], [403, null]);
    });
  });
});

describe('problem', () => {
  it('builds an RFC 9457 response', async () => {
    const res = problem(422, {
      detail: 'The message was not sent.',
      errors: [{ detail: 'Enter your name.', pointer: '#/name' }],
      headers: { Vary: 'Origin' },
    });
    assert.equal(res.status, 422);
    assert.equal(res.headers.get('content-type'), 'application/problem+json');
    assert.equal(res.headers.get('vary'), 'Origin');
    assert.deepEqual(await res.json(), {
      type: 'about:blank', title: 'Unprocessable Content', status: 422,
      detail: 'The message was not sent.',
      errors: [{ detail: 'Enter your name.', pointer: '#/name' }],
    });
  });
  it('leaves out detail and errors when they are not given', async () => {
    assert.deepEqual(await problem(503).json(), { type: 'about:blank', title: 'Service Unavailable', status: 503 });
  });
  // RFC 9457, 4.2.1: with type "about:blank" the title is the status phrase.
  for (const [status, title] of [[400, 'Bad Request'], [403, 'Forbidden'], [404, 'Not Found'], [405, 'Method Not Allowed'], [413, 'Content Too Large'],
    [415, 'Unsupported Media Type'], [500, 'Internal Server Error'], [502, 'Bad Gateway']]) {
    it(`titles a ${status} "${title}"`, async () => {
      assert.equal((await problem(status).json()).title, title);
    });
  }
});

describe('guard: an origin is matched whole, never by prefix or suffix', () => {
  const env = { GO_ALLOWED_ORIGINS: 'https://app.example.com' };
  for (const origin of [
    'https://app.example.com.evil.test',
    'https://evil-app.example.com',
    'https://xapp.example.com',
    'https://app.example.com:8443',
    'http://app.example.com',
  ]) {
    it(`a list holding https://app.example.com refuses ${origin}`, () => {
      assert.equal(guard(req('POST', { 'sec-fetch-site': 'cross-site', origin }), env).allowed, false);
    });
  }
  for (const origin of ['https://evil.site.test', 'https://notsite.test', 'https://site.test.evil.test', 'https://site.test:8443']) {
    it(`without Sec-Fetch-Site, host site.test refuses ${origin}`, () => {
      assert.equal(guard(req('POST', { origin }), {}).allowed, false);
    });
  }
});

describe('guard: GO_ALLOWED_ORIGINS is read forgivingly, and never widened by a mistake', () => {
  const cross = (origin) => req('POST', { 'sec-fetch-site': 'cross-site', origin });

  it('accepts a list as well as a comma-separated string', () => {
    const env = { GO_ALLOWED_ORIGINS: ['https://app.example.com', 'https://two.example.com'] };
    assert.equal(guard(cross('https://two.example.com'), env).allowed, true);
    assert.equal(guard(cross('https://evil.test'), env).allowed, false);
  });

  it('reduces an entry with a trailing slash or a path to its origin', () => {
    const env = { GO_ALLOWED_ORIGINS: 'https://app.example.com/, https://two.example.com/contact' };
    assert.deepEqual(guard(cross('https://app.example.com'), env).cors, { 'Access-Control-Allow-Origin': 'https://app.example.com', Vary: 'Origin' });
    assert.equal(guard(cross('https://two.example.com'), env).allowed, true);
  });

  it('ignores "null" and entries that are not origins', () => {
    const env = { GO_ALLOWED_ORIGINS: 'null, not a url, app.example.com, data:text/html, https://app.example.com' };
    assert.equal(guard(cross('null'), env).allowed, false);
    assert.equal(guard(req('POST', { origin: 'null' }), env).allowed, false);
    assert.equal(guard(cross('https://app.example.com'), env).allowed, true);
  });

  for (const value of [42, true, {}, null]) {
    it(`a value of ${JSON.stringify(value)} lists nothing and does not throw`, () => {
      const env = { GO_ALLOWED_ORIGINS: value };
      assert.equal(guard(cross('https://app.example.com'), env).allowed, false);
      assert.equal(guard(req('POST', { 'sec-fetch-site': 'same-origin', origin: 'https://site.test' }), env).allowed, true);
      assert.equal(preflight(req('OPTIONS', { origin: 'https://app.example.com' }), env, 'POST, OPTIONS').status, 403);
    });
  }
});
