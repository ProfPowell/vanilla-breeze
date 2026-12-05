# Form Next steps 1 and 2: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the open mail relay at `/go/email` (step 1), then fix the Vanilla Breeze form defects that lose, duplicate or hide a user's data (step 2: V1, V2, V3, V5, V6, V7, V8, V12, V13).

**Architecture:** Part A splits mail in two: `/go/email` becomes an internal sender that needs a server secret, and a new public `/go/contact` sends only to an address in the server's configuration, behind a cross-site check. The client utility stops sending a recipient. Part B fixes the form coordinator, the email and newsletter utilities, draft autosave and the mask where they are, and proves each fix against a test server that can answer with a redirect, a 422, a 500 and no answer at all.

**Tech Stack:** Cloudflare Pages Functions on the Fetch API `Request` and `Response`; vanilla JavaScript modules; `node:test` for unit tests; Playwright (headless, working tree served from disk) for behaviour tests.

**Spec:** [form-next-design.md](./form-next-design.md). This plan implements section 9, steps 1 and 2. It argues from sections 2 (ground rules), 3.5 (defects), 4.1 (the gate), 4.4 (server rule 2), 5.5 (outcomes), 7 (security) and decision 9. Beads: `rxwfy` (Part A), `xbxgf`, `u2350`, `i07ae` (Part B), `to4b9` (the plan).

## Global Constraints

- "No public endpoint takes a recipient" (decision 9). Mail is sent only by server code.
- "A failure never costs the user their input" (ground rule 7): a request that fails, times out or is refused leaves every field, every selected file and any saved draft as it was.
- "First party by default" (ground rule 8): an endpoint refuses an unsafe request from another site unless its origin is on a configured list, which is empty by default.
- Step 2 adds no request features: "There is no new surface in any of this." The one exception is `data-message-success`, the override for the one new string (task 13).
- Fetch mode's defaults do not change in this plan: a missing `method` still means POST and a missing `enctype` still means multipart. Both change in step 3.
- No new dependencies. Platform APIs only.
- Vanilla Breeze is pre-release: breaking changes are fine, and no compatibility shims or redirects are added.
- Behaviour tests are headless Playwright specs under `tests/components/`. No browser MCP tools.
- Commits are small, conventional, made on `work/next`, and every message ends with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Documentation ships in the same task as the behaviour it describes. Demos use no `<div>`.
- If a bundle goes over budget, raise the limit in `scripts/bundle-budget.config.json` with a dated `_comment_*` entry. Do not trim code to fit.
- Only this repository changes. html-star and the other sibling repositories are not touched, and the five untracked files in the working tree are left alone.

## Review Focus

Each line names an input the design implies and a reasonable expectation. The test that pins it is in the task named at the end of the line.

1. A second submission that arrives another way while the first is pending (Enter again, or a different submit button with its own `formaction`): exactly one request is sent. Task 10.
2. The Back button after a redirect, when the browser restores the page from its back/forward cache: the form is usable, not stuck in its sending state. Task 14.
3. A server error keyed to a radio group, to a hidden input, or to a name no control has: the message is still visible, in the form-level region. Task 12.
4. A contact request whose body is not a form (not JSON, a list, a field that is not text, too large): a 400, 422 or 413 problem response, never a 500 and never a send. Task 3.
5. A masked value that had too many digits and is then corrected by the user: it is formatted and valid again without retyping. Task 18.

## Calls made in this plan

The design left these to the builder. Each is a decision a reviewer may want to change before work starts.

| Call | Chosen | Why |
| --- | --- | --- |
| The public endpoint | `POST /go/contact`, body is the form's own fields (`name`, `email`, `subject`, `message`), JSON only for now | Step 3 makes first-party endpoints accept ordinary form posts; a flat body means only the encodings are added then |
| Configuration | `GO_EMAIL_SECRET`, `CONTACT_TO`, `GO_ALLOWED_ORIGINS` | Unset means closed: `/go/email` answers 401 and `/go/contact` answers 503, and neither stores anything. The live site needs no dashboard change to be safe |
| `data-vb-email-form` | Becomes a boolean attribute; a value is ignored. Not renamed | The template is now the server's business. A rename to `data-vb-contact-form` would touch every page and is not needed to close the relay |
| Error format | `/go/contact` answers RFC 9457 problem JSON (decision 4). `/go/email` and the other services keep the `/go` envelope | The other services are step 3 |
| The docs demo | Answers `/go/contact` in the page, as the fetch demo already does | The live site has no inbox configured, and real demo endpoints are step 4 |
| A redirect (V5) | Counts as an accepted submission: `data-success` is set, the draft is cleared and the page navigates | Server rule 3 says a redirect follows a successful write, and it is what a native form does. A server that redirects an expired session to a login page, in place of a 401, still loses the draft, as with a native form today |
| A success with no authored element (V13) | A generated `role="status"` message at the end of the form, default "Sent. Thank you."; the form stays visible and focus stays on the submit control | The form only goes away when the author provided something to replace it |
| `data-submit` alone (V6) | The browser shows its own validation messages; then the gate and the chosen mode run | Section 4.1 |
| An unsupported value (V2) | `method` other than `get` or `post`, or an `enctype` outside the three native ones: nothing is sent, the form-level error shows, the console names the element | Step 3 widens what is accepted; the error path stays for values that are still wrong |
| Utilities with `data-validate` (V8) | The utility sets `data-submit="event"` on the form and sends on `vb:submit` | It uses the coordinator's documented hand-off, so validation, bot protection and the in-flight guard all run first, in any script order |
| The mask (V7) | No automatic `maxlength`; a value with more characters than the mask holds is left exactly as it is and marked invalid; the card preset takes 15 to 19 digits | "Stop changing digits." Formatting on blur, renamed presets and submitting the unformatted value stay in step 5 |

## Not in this plan

- The cross-site check on the other unsafe `/go` endpoints (newsletter, notify), and removing their `Access-Control-Allow-Origin: *`. Step 3.
- A rate limit or a bot check on `/go/contact`. It belongs with `admin/research/form-bot-strategy.md`.
- Any server code that mails an address a browser supplied (a newsletter welcome, a page-watch alert). Nothing sends such mail today. It needs confirmed opt-in designed first.
- Everything in step 3 and later: real methods, JSON, headers, the form re-render, RFC 9457 in the coordinator, a time limit.

## File map

| File | Change | Responsibility |
| --- | --- | --- |
| `functions/_lib/go/guard.js` | create | The cross-site check and CORS for listed origins |
| `functions/_lib/go/problem.js` | create | RFC 9457 responses |
| `functions/_lib/go/shared.js` | modify | `json` and `err` can omit CORS headers |
| `functions/_lib/go/email.js` | modify | `queueEmail` for server code; `sendEmail` behind the secret |
| `functions/_lib/go/contact.js` | create | Validate a contact form and send it to the configured inbox |
| `functions/go/email.js`, `functions/go/contact.js` | modify, create | Routes |
| `admin/reference-implementations/**` | modify | The same contract in the three starter kits |
| `src/lib/vb-service.js` | modify | Parse any `+json` response |
| `src/utils/email-form-init.js`, `newsletter-form-init.js` | modify | No recipient; yield to the coordinator |
| `scripts/test-server-forms.mjs`, `scripts/test-server.mjs` | create, modify | Form outcome routes for tests |
| `tests/support/form-page.js` | create | Shared fixture loader and request recorder |
| `src/lib/form-coordinated.js` | create | The one selector that says "the coordinator gates this form" |
| `src/lib/form-coordinator.js` | modify | V1, V2, V3, V5, V6, V13 |
| `src/custom-elements/form-field/styles.css` | modify | Success and error region rules |
| `src/utils/loading-button-init.js`, `src/lib/wizard.js` | modify | Use the shared selector |
| `src/utils/autosave-init.js` | modify | V12 |
| `src/utils/mask-init.js` | modify | V7 |

---

# Part A: close `/go/email`

Start: `bd update rxwfy --claim`.

### Task 1: Cross-site guard and problem responses

**Files:**
- Create: `functions/_lib/go/guard.js`, `functions/_lib/go/problem.js`
- Test: `tests/unit/go-guard.test.js`

**Interfaces:**
- Produces: `guard(request, env)` returning `{ allowed: true, cors: Record<string, string> }` or `{ allowed: false }`; `preflight(request, env, methods)` returning a `Response`; `problem(status, title, { detail?, errors?, headers? })` returning a `Response`. `env.GO_ALLOWED_ORIGINS` is a comma-separated list of origins.

- [ ] **Step 1: Write the failing test**

```js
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
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/unit/go-guard.test.js`
Expected: FAIL, `Cannot find module … functions/_lib/go/guard.js`

- [ ] **Step 3: Implement `guard`, `preflight` and `problem`**

`guard` follows section 4.4 of the spec: `GET`, `HEAD` and `OPTIONS` pass. With `Sec-Fetch-Site`, `same-origin` and `none` pass, and `same-site` and `cross-site` pass only for a listed `Origin`. Without it, an `Origin` whose host equals the request URL's host passes, any other `Origin` passes only if listed, and no `Origin` at all passes. A listed origin gets `{ 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }` in `cors`; every other pass gets `{}`. Origins are compared as exact strings after trimming the list entries. Neither module imports anything.

- [ ] **Step 4: Run it and see it pass**

Run: `node --test tests/unit/go-guard.test.js`
Expected: PASS, 16 tests

- [ ] **Step 5: Commit**

```bash
git add functions/_lib/go/guard.js functions/_lib/go/problem.js tests/unit/go-guard.test.js
git commit -m "feat(go): cross-site guard and problem responses"
```

### Task 2: `/go/email` becomes an internal sender

**Files:**
- Modify: `functions/_lib/go/shared.js:11-25`, `functions/_lib/go/email.js:27-90`, `functions/go/email.js`
- Test: `tests/unit/go-email.test.js`

**Interfaces:**
- Produces: `queueEmail(env, { to, template, data })` resolving to `{ ok: true, id: string, delivery: 'sent' | 'queued' }` or `{ ok: false, status: 422 | 502, code: string, message: string }`; `isAddress(value)` returning a boolean; `sendEmail(request, env)` returning a `Response`; `json(body, status = 200, extraHeaders = {}, { cors = true } = {})`; `err(status, code, message, { cors = true, headers = {} } = {})`.

- [ ] **Step 1: Write the failing test**

```js
// @ts-nocheck -- fake KV/env objects intentionally diverge from Workers types
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { sendEmail, queueEmail } from '../../functions/_lib/go/email.js';

function fakeEnv(extra = {}) {
  const store = new Map();
  return {
    store,
    VB_KV: {
      async get(key, type) { const v = store.get(key); return v == null ? null : (type === 'json' ? JSON.parse(v) : v); },
      async put(key, value) { store.set(key, value); },
      async delete(key) { store.delete(key); },
    },
    ...extra,
  };
}

const post = (body, headers = {}) => new Request('https://site.test/go/email', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const MESSAGE = { to: 'reader@example.com', template: 'newsletter-welcome', data: { lists: ['release-notes'] } };
const TRANSPORT = { RESEND_API_KEY: 'k', RESEND_FROM: 'noreply@site.test' };

let sent; let realFetch;
beforeEach(() => {
  sent = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response('{"id":"provider-1"}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

describe('POST /go/email is closed without the server secret', () => {
  it('answers 401 when no secret is configured, and stores and sends nothing', async () => {
    const env = fakeEnv(TRANSPORT);
    const res = await sendEmail(post(MESSAGE, { authorization: 'Bearer anything' }), env);
    assert.equal(res.status, 401);
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  for (const [name, headers] of [
    ['no Authorization header', {}],
    ['a wrong secret', { authorization: 'Bearer wrong' }],
    ['another scheme', { authorization: 'Basic czNjcjN0' }],
  ]) {
    it(`answers 401 for ${name}`, async () => {
      const env = fakeEnv({ GO_EMAIL_SECRET: 's3cr3t', ...TRANSPORT });
      const res = await sendEmail(post(MESSAGE, headers), env);
      assert.equal(res.status, 401);
      assert.equal(res.headers.get('www-authenticate'), 'Bearer');
      assert.equal(res.headers.get('access-control-allow-origin'), null);
      assert.deepEqual(await res.json(), { error: 'unauthorized', message: 'A server secret is required', status: 401 });
      assert.equal(env.store.size, 0);
      assert.equal(sent.length, 0);
    });
  }
});

describe('POST /go/email with the server secret', () => {
  const AUTH = { authorization: 'Bearer s3cr3t' };
  const env = () => fakeEnv({ GO_EMAIL_SECRET: 's3cr3t', ...TRANSPORT });

  it('sends through the transport and answers 202 with no CORS header', async () => {
    const e = env();
    const res = await sendEmail(post(MESSAGE, AUTH), e);
    assert.equal(res.status, 202);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const body = await res.json();
    assert.equal(body.status, 'queued');
    assert.match(body.id, /^msg_/);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.to, 'reader@example.com');
    assert.equal(JSON.parse(e.store.get(`email:${body.id}`)).status, 'sent');
  });

  it('refuses a template that is not registered', async () => {
    const e = env();
    const res = await sendEmail(post({ ...MESSAGE, template: 'anything-else' }, AUTH), e);
    assert.equal(res.status, 422);
    assert.equal((await res.json()).error, 'invalid_input');
    assert.equal(e.store.size, 0);
    assert.equal(sent.length, 0);
  });

  for (const [name, to] of [
    ['a list', ['a@example.com']],
    ['an object', { address: 'a@example.com' }],
    ['two lines', 'a@example.com\r\nBcc: b@example.com'],
    ['empty', ''],
  ]) {
    it(`refuses a recipient that is ${name}`, async () => {
      const res = await sendEmail(post({ ...MESSAGE, to }, AUTH), env());
      assert.equal(res.status, 422);
      assert.equal(sent.length, 0);
    });
  }

  it('answers 503 when the KV binding is missing', async () => {
    const res = await sendEmail(post(MESSAGE, AUTH), { GO_EMAIL_SECRET: 's3cr3t' });
    assert.equal(res.status, 503);
  });
});

describe('queueEmail (server code)', () => {
  it('records only when no transport is configured', async () => {
    const env = fakeEnv();
    const result = await queueEmail(env, MESSAGE);
    assert.deepEqual({ ok: result.ok, delivery: result.delivery }, { ok: true, delivery: 'queued' });
    assert.equal(sent.length, 0);
    assert.equal(JSON.parse(env.store.get(`email:${result.id}`)).to, 'reader@example.com');
  });

  it('reports a transport failure as 502 and keeps the record as failed', async () => {
    globalThis.fetch = async () => new Response('{"message":"bad key"}', { status: 401, headers: { 'content-type': 'application/json' } });
    const env = fakeEnv(TRANSPORT);
    const result = await queueEmail(env, MESSAGE);
    assert.deepEqual({ ok: result.ok, status: result.status, code: result.code }, { ok: false, status: 502, code: 'upstream_error' });
    assert.equal(JSON.parse([...env.store.values()][0]).status, 'failed');
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/unit/go-email.test.js`
Expected: FAIL, `queueEmail` is not exported

- [ ] **Step 3: Give `json` and `err` in `shared.js` the option to omit CORS headers**

Signatures as in Interfaces. Existing callers pass three arguments and keep today's headers.

- [ ] **Step 4: Rewrite the sending half of `email.js`**

`isAddress(value)`: a string of at most 254 characters with no character in `\u0000-\u001f` or `\u007f`, matching `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`. `queueEmail` refuses (`422`, `invalid_input`) a `to` that is not an address, a `template` that is not a key of `TEMPLATES`, and a `data` that is present and not a plain object; it does this before writing to KV. Otherwise it keeps today's behaviour: record under `email:<id>` with the 30-day TTL, send through Resend when both variables are set, update the record to `sent` or `failed`. `renderTemplate` loses its fallback for an unregistered name.

`sendEmail` checks, in this order: the secret (401 with `WWW-Authenticate: Bearer`), the KV binding (503), the JSON body (400), then `queueEmail`. The secret is read from `Authorization: Bearer <value>`. It is compared with `env.GO_EMAIL_SECRET` by hashing both with SHA-256 (`crypto.subtle.digest`) and comparing all 32 bytes without an early exit. When `GO_EMAIL_SECRET` is unset the answer is always 401. Every response from `sendEmail` is built with `{ cors: false }`. The 202 body stays `{ status: 'queued', id }`.

- [ ] **Step 5: Reduce `functions/go/email.js` to one export**

```js
import { sendEmail } from '../_lib/go/email.js';

export const onRequestPost = ({ request, env }) => sendEmail(request, env);
```

The `onRequestOptions` export goes: no browser calls this endpoint.

- [ ] **Step 6: Run it and see it pass**

Run: `node --test tests/unit/go-email.test.js`
Expected: PASS, 13 tests

- [ ] **Step 7: Commit**

```bash
git add functions/_lib/go/shared.js functions/_lib/go/email.js functions/go/email.js tests/unit/go-email.test.js
git commit -m "fix(go)!: /go/email sends only for a caller with the server secret"
```

### Task 3: The public contact endpoint

**Files:**
- Create: `functions/_lib/go/contact.js`, `functions/go/contact.js`
- Test: `tests/unit/go-contact.test.js`

**Interfaces:**
- Consumes: `guard`, `preflight` and `problem` from task 1; `queueEmail` and `isAddress` from task 2.
- Produces: `CONTACT_LIMITS = { name: 200, email: 254, subject: 200, message: 10000, body: 32768 }`; `validateContact(body)` returning `{ data: { name, email, subject, message } }` or `{ errors: { detail, pointer }[] }`; `submitContact(request, env)` and `contactPreflight(request, env)` returning a `Response`.

- [ ] **Step 1: Write the failing test**

Start the file with the header, `fakeEnv`, and the `fetch` stub in `beforeEach` and `afterEach` exactly as in task 2's test, then:

```js
import { submitContact, contactPreflight, validateContact, CONTACT_LIMITS } from '../../functions/_lib/go/contact.js';

const VALID = { name: 'Ada Lovelace', email: 'ada@example.com', subject: 'Hello', message: 'A note.' };
const SAME = { 'sec-fetch-site': 'same-origin' };
const post = (body, headers = SAME) => new Request('https://site.test/go/contact', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const configured = (extra = {}) => fakeEnv({ CONTACT_TO: 'owner@site.test', RESEND_API_KEY: 'k', RESEND_FROM: 'noreply@site.test', ...extra });

describe('POST /go/contact', () => {
  it('sends to the configured inbox and ignores a recipient or template in the request', async () => {
    const env = configured();
    const res = await submitContact(post({ ...VALID, to: 'victim@example.com', template: 'newsletter-welcome', data: { x: 1 } }), env);
    assert.equal(res.status, 202);
    const { id, status } = await res.json();
    assert.equal(status, 'queued');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.to, 'owner@site.test');
    assert.match(sent[0].body.text, /^New contact-form submission/);
    const record = JSON.parse(env.store.get(`email:${id}`));
    assert.equal(record.to, 'owner@site.test');
    assert.equal(record.template, 'contact-form');
    assert.deepEqual(record.data, VALID);
  });

  it('is closed (503) until CONTACT_TO is configured, and stores nothing', async () => {
    const env = fakeEnv({ RESEND_API_KEY: 'k', RESEND_FROM: 'noreply@site.test' });
    const res = await submitContact(post(VALID), env);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('content-type'), 'application/problem+json');
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  it('refuses a request from another site (403)', async () => {
    const env = configured();
    const res = await submitContact(post(VALID, { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), env);
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  it('accepts a listed origin and names it in the CORS header', async () => {
    const env = configured({ GO_ALLOWED_ORIGINS: 'https://app.example.com' });
    const res = await submitContact(post(VALID, { 'sec-fetch-site': 'cross-site', origin: 'https://app.example.com' }), env);
    assert.equal(res.status, 202);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://app.example.com');
  });

  it('answers 422 problem JSON listing every invalid field, and sends nothing', async () => {
    const env = configured();
    const res = await submitContact(post({ name: ' ', email: 'not-an-address', subject: 'x'.repeat(201), message: '' }), env);
    assert.equal(res.status, 422);
    assert.equal(res.headers.get('content-type'), 'application/problem+json');
    assert.deepEqual(await res.json(), {
      type: 'about:blank', title: 'Invalid form data', status: 422, detail: 'The message was not sent.',
      errors: [
        { detail: 'Enter your name.', pointer: '#/name' },
        { detail: 'Enter an email address like name@example.com.', pointer: '#/email' },
        { detail: 'Subject must be 200 characters or fewer.', pointer: '#/subject' },
        { detail: 'Enter a message.', pointer: '#/message' },
      ],
    });
    assert.equal(env.store.size, 0);
    assert.equal(sent.length, 0);
  });

  it('records without sending when no transport is configured', async () => {
    const env = fakeEnv({ CONTACT_TO: 'owner@site.test' });
    const res = await submitContact(post(VALID), env);
    assert.equal(res.status, 202);
    assert.equal(sent.length, 0);
    assert.equal(env.store.size, 1);
  });
});

describe('POST /go/contact with a body that is not a contact form (Review Focus 4)', () => {
  for (const [name, body] of [['not JSON', 'name=Ada'], ['a list', '[]'], ['a string', '"hello"'], ['null', 'null'], ['empty', '']]) {
    it(`answers 400 for a body that is ${name}`, async () => {
      const env = configured();
      const res = await submitContact(post(body), env);
      assert.equal(res.status, 400);
      assert.equal(res.headers.get('content-type'), 'application/problem+json');
      assert.equal(env.store.size, 0);
      assert.equal(sent.length, 0);
    });
  }

  it('answers 422, not 500, when a field is not text', async () => {
    const res = await submitContact(post({ name: { first: 'Ada' }, email: ['ada@example.com'], message: 42 }), configured());
    assert.equal(res.status, 422);
    assert.deepEqual((await res.json()).errors.map((e) => e.pointer), ['#/name', '#/email', '#/message']);
  });

  it('answers 413 for a body over the limit', async () => {
    const res = await submitContact(post({ ...VALID, message: 'x'.repeat(CONTACT_LIMITS.body) }), configured());
    assert.equal(res.status, 413);
    assert.equal(sent.length, 0);
  });

  it('refuses a line break in a single-line field', () => {
    const { errors } = validateContact({ ...VALID, name: 'Ada\r\nBcc: b@example.com', subject: 'Hi\nthere' });
    assert.deepEqual(errors, [
      { detail: 'Name must be a single line.', pointer: '#/name' },
      { detail: 'Subject must be a single line.', pointer: '#/subject' },
    ]);
  });

  it('keeps a message at the limit, trims the single-line fields and defaults the subject', () => {
    const { data } = validateContact({ name: '  Ada  ', email: ' ada@example.com ', message: 'x'.repeat(CONTACT_LIMITS.message) });
    assert.deepEqual({ name: data.name, email: data.email, subject: data.subject, length: data.message.length },
      { name: 'Ada', email: 'ada@example.com', subject: '', length: 10000 });
  });
});

describe('OPTIONS /go/contact', () => {
  const options = (origin) => new Request('https://site.test/go/contact', { method: 'OPTIONS', headers: { origin } });
  it('allows POST from a listed origin only', () => {
    const env = { GO_ALLOWED_ORIGINS: 'https://app.example.com' };
    const ok = contactPreflight(options('https://app.example.com'), env);
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
    assert.equal(contactPreflight(options('https://evil.test'), env).status, 403);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/unit/go-contact.test.js`
Expected: FAIL, `Cannot find module … functions/_lib/go/contact.js`

- [ ] **Step 3: Implement `functions/_lib/go/contact.js`**

`validateContact` reports at most one error per field, in the order name, email, subject, message. A value that is not a string counts as missing. `name`, `email` and `subject` are trimmed; `message` is kept as sent. Within a field the checks run in the order missing, single line, length. Messages not already in the test: "Name must be 200 characters or fewer.", "Message must be 10,000 characters or fewer." A single-line field fails on any character in `\u0000-\u001f` or `\u007f`. `email` uses `isAddress`. A missing `subject` becomes `''`. Only the four fields reach `data`.

`submitContact` checks, in this order, and answers every failure with `problem()` carrying the guard's `cors` headers: `guard` (403, "Cross-site request refused"); the KV binding and `CONTACT_TO` (503, "Contact form not configured"); the size, from `Content-Length` and again from the text that was read (413, "Message too large"); JSON that parses to a plain object (400, "Body must be a JSON object"); `validateContact` (422, title and detail as in the test); `queueEmail(env, { to: env.CONTACT_TO, template: 'contact-form', data })` (502, "The message could not be sent"). Success is `json({ status: 'queued', id }, 202, cors, { cors: false })`.

`contactPreflight` is `preflight(request, env, 'POST, OPTIONS')`.

- [ ] **Step 4: Add the route `functions/go/contact.js`**

```js
import { submitContact, contactPreflight } from '../_lib/go/contact.js';

export const onRequestOptions = ({ request, env }) => contactPreflight(request, env);
export const onRequestPost = ({ request, env }) => submitContact(request, env);
```

- [ ] **Step 5: Run it and see it pass**

Run: `node --test tests/unit/go-contact.test.js`
Expected: PASS, 16 tests

- [ ] **Step 6: Commit**

```bash
git add functions/_lib/go/contact.js functions/go/contact.js tests/unit/go-contact.test.js
git commit -m "feat(go): /go/contact sends to the configured inbox only"
```

### Task 4: The email form utility sends no recipient

**Files:**
- Modify: `src/lib/vb-service.js:76-82`, `src/utils/email-form-init.js:1-114`, `demos/examples/demos/email-form-contact.html`, `site/src/pages/docs/attributes/data-vb-email-form.html`
- Create: `tests/support/form-page.js`, `tests/components/email-newsletter-forms.spec.js`
- Test: `tests/unit/vb-service.test.js` (add one test)

**Interfaces:**
- Produces, for every later Playwright task: `loadForm(page, body, ready = 'form[data-vb-enhanced]')`, which serves a fixture page (`<main>${body}</main>`, `/src/main.css`, `/src/main.js`) from an intercepted URL on the test server's origin with `/src/**` read from the working tree, and waits up to 5 seconds for `ready`; and `recordRequests(page)`, which returns a live array of `{ method, path, search, body }` for every request the page sends to `/__form/*` or `/go/*`.

- [ ] **Step 1: Write the failing unit test for `VBService`**

Add to `tests/unit/vb-service.test.js`, using that file's `makeResponse` and `nextResponse`:

```js
it('parses a problem+json error body', async () => {
  nextResponse = makeResponse({
    status: 422, contentType: 'application/problem+json',
    body: { type: 'about:blank', title: 'Invalid form data', status: 422 },
  });
  await assert.rejects(
    () => new VBService('contact').post('/', {}),
    (e) => e instanceof VBServiceError && e.status === 422 && e.body.title === 'Invalid form data',
  );
});
```

Run: `node --test tests/unit/vb-service.test.js`
Expected: FAIL: `e.body` is a string, so `e.body.title` is undefined

- [ ] **Step 2: Make `parseResponseBody` treat any `json` or `+json` content type as JSON**

The test is `/[/+]json\b/i` on the content type. Run the unit test again. Expected: PASS.

- [ ] **Step 3: Create `tests/support/form-page.js`**

Signatures as in Interfaces. `loadForm` follows `load()` in `tests/components/form-coordinator-submitter.spec.js:20-39`, with the ready selector as a parameter and a 5-second timeout on it. `recordRequests` listens to `page.on('request')` and keeps `request.postData()` as `body`.

- [ ] **Step 4: Write the failing behaviour test**

`tests/components/email-newsletter-forms.spec.js`:

```js
/**
 * data-vb-email-form and data-vb-newsletter-form: what they send, and that
 * they wait for the form coordinator when the form has data-validate.
 * Tests the working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { loadForm, recordRequests } from '../support/form-page.js';

const EMAIL_READY = 'form[data-vb-email-form-init]';
const CONTACT = (attrs = '') => `<form action="/contact" method="post" data-vb-email-form ${attrs}>
  <label for="n">Name</label><input id="n" name="name" required>
  <label for="e">Email</label><input id="e" name="email" type="email" required>
  <label for="s">Subject</label><input id="s" name="subject">
  <label for="m">Message</label><textarea id="m" name="message" required></textarea>
  <output data-vb-email-status aria-live="polite"></output>
  <button type="submit" id="go">Send</button>
</form>`;

async function fillContact(page) {
  await page.fill('#n', 'Ada');
  await page.fill('#e', 'ada@example.com');
  await page.fill('#s', 'Hello');
  await page.fill('#m', 'A note.');
}

const accept = (page) => page.route('**/go/**', (route) => route.fulfill({
  status: 202, contentType: 'application/json', body: '{"status":"queued","id":"msg_test"}',
}));

test.describe('data-vb-email-form', () => {
  test('posts the fields to /go/contact and never a recipient', async ({ page }) => {
    const sent = recordRequests(page);
    await accept(page);
    await loadForm(page, CONTACT('data-vb-email-to="victim@example.com"'), EMAIL_READY);
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.map((r) => ({ path: r.path, body: JSON.parse(r.body) }))).toEqual([
      { path: '/go/contact', body: { name: 'Ada', email: 'ada@example.com', subject: 'Hello', message: 'A note.' } },
    ]);
  });

  test('a refused send keeps what was typed and reports the problem body', async ({ page }) => {
    await page.route('**/go/**', (route) => route.fulfill({
      status: 422, contentType: 'application/problem+json',
      body: '{"type":"about:blank","title":"Invalid form data","status":422,"errors":[{"detail":"Enter a message.","pointer":"#/message"}]}',
    }));
    await loadForm(page, CONTACT(), EMAIL_READY);
    await fillContact(page);
    const detail = page.evaluate(() => new Promise((resolve) => {
      document.addEventListener('vb-email-form:error', (e) => resolve({ status: e.detail.status, title: e.detail.body.title }), { once: true });
    }));
    await page.click('#go');
    expect(await detail).toEqual({ status: 422, title: 'Invalid form data' });
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'error');
    await expect(page.locator('#m')).toHaveValue('A note.');
  });
});
```

Run: `npx playwright test tests/components/email-newsletter-forms.spec.js --project=desktop`
Expected: FAIL: today's utility treats a bare attribute as a markup error and lets the form submit natively, so no status appears and nothing reaches `/go/contact`. (If `site/dist/pages` is missing, run `npm run build` once first; the test server needs it to start.)

- [ ] **Step 5: Change `email-form-init.js`**

The utility posts `collectData(form)` with `new VBService('contact').post('/', data)`. It reads neither `data-vb-email-to` nor the attribute's value, so a bare `data-vb-email-form` works and the early return for an empty value goes. `vb-email-form:submitting` has `detail: {}`. The file's header comment describes the new behaviour and no longer contains the string `data-vb-email-to`, because `src/htmlvalidate/data-attributes.cjs` is generated from the source.

- [ ] **Step 6: Run the behaviour test and see it pass**

Run: `npx playwright test tests/components/email-newsletter-forms.spec.js --project=desktop`
Expected: PASS, 2 tests

- [ ] **Step 7: Update the demo and the attribute page**

`demos/examples/demos/email-form-contact.html`: the form is `<form action="/contact" method="POST" data-vb-email-form …>` with no `data-vb-email-to`; the title and intro say `/go/contact` and `VBService('contact')` and that the server decides who receives the message. Add, before the existing inline module script, a script that answers the request in the page:

```html
<script type="module">
  // Demo only: this static site has no contact inbox configured, so the
  // request to /go/contact is answered here. A real site answers it on the server.
  const realFetch = window.fetch;
  window.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.pathname !== '/go/contact') return realFetch(input, init);
    return Promise.resolve(new Response('{"status":"queued","id":"msg_demo"}', {
      status: 202, headers: { 'content-type': 'application/json' },
    }));
  };
</script>
```

`site/src/pages/docs/attributes/data-vb-email-form.html`: the front matter description and the overview say the form's fields go to `/go/contact` through `VBService('contact')` and that the recipient is set on the server. The markup example loses `data-vb-email-to` and the attribute's value. In the attributes table the `data-vb-email-to` row goes and the first row reads "Boolean. Sends the form's fields to the site's contact endpoint. A value is ignored." The `vb-email-form:submitting` row has an empty detail. The Backend section names `functions/go/contact.js`, `CONTACT_TO`, and says `/go/email` is internal. The Related link text becomes "Service contracts › /go/contact".

- [ ] **Step 8: Regenerate the attribute list and check it**

Run: `npm run build:api && grep -c 'data-vb-email-to' src/htmlvalidate/data-attributes.cjs`
Expected: `0`

Run: `npm run lint:html && npm run conformance`
Expected: both exit 0

- [ ] **Step 9: Commit**

```bash
git add src/lib/vb-service.js src/utils/email-form-init.js src/htmlvalidate/data-attributes.cjs tests/support/form-page.js tests/components/email-newsletter-forms.spec.js tests/unit/vb-service.test.js demos/examples/demos/email-form-contact.html site/src/pages/docs/attributes/data-vb-email-form.html
git commit -m "fix(email-form)!: send the fields to /go/contact, never a recipient"
```

Add any other file `npm run build:api` regenerated.

### Task 5: The Cloudflare reference implementation

**Files:**
- Modify: `admin/reference-implementations/cloudflare/src/shared.js`, `src/email.js`, `src/index.js`, `README.md`, `wrangler.toml`
- Create: `admin/reference-implementations/cloudflare/src/guard.js`, `src/problem.js`, `src/contact.js`
- Test: `tests/unit/go-reference.test.js`

**Interfaces:**
- Consumes: the five modules from tasks 1 to 3, copied byte for byte.

- [ ] **Step 1: Write the failing test**

```js
// @ts-nocheck -- fake KV/env objects intentionally diverge from Workers types
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const LIVE = join(ROOT, 'functions', '_lib', 'go');
const REF = join(ROOT, 'admin', 'reference-implementations');

const fakeEnv = (extra = {}) => {
  const store = new Map();
  return { store, VB_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } }, ...extra };
};

describe('Cloudflare reference implementation', () => {
  for (const file of ['shared.js', 'guard.js', 'problem.js', 'email.js', 'contact.js']) {
    it(`${file} is the live module, unchanged`, async () => {
      assert.equal(await readFile(join(REF, 'cloudflare', 'src', file), 'utf8'), await readFile(join(LIVE, file), 'utf8'));
    });
  }

  it('keeps /go/email closed and routes /go/contact', async () => {
    const worker = (await import(pathToFileURL(join(REF, 'cloudflare', 'src', 'index.js')).href)).default;
    const closed = await worker.fetch(new Request('https://site.test/go/email', {
      method: 'POST', body: '{"to":"a@example.com","template":"contact-form"}',
    }), fakeEnv());
    assert.equal(closed.status, 401);

    const env = fakeEnv({ CONTACT_TO: 'owner@site.test' });
    const ok = await worker.fetch(new Request('https://site.test/go/contact', {
      method: 'POST', headers: { 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Hi', to: 'victim@example.com' }),
    }), env);
    assert.equal(ok.status, 202);
    assert.equal(JSON.parse([...env.store.values()][0]).to, 'owner@site.test');

    const preflight = await worker.fetch(new Request('https://site.test/go/email', { method: 'OPTIONS', headers: { origin: 'https://evil.test' } }), fakeEnv());
    assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  });
});
```

Run: `node --test tests/unit/go-reference.test.js`
Expected: FAIL: `shared.js` differs and `guard.js` is missing

- [ ] **Step 2: Copy the five modules and rewire the router**

Copy `shared.js`, `guard.js`, `problem.js`, `email.js` and `contact.js` from `functions/_lib/go/`. In `src/index.js`: `OPTIONS /go/contact` goes to `contactPreflight`, `OPTIONS /go/email` answers 404 with no CORS headers (`err(404, 'not_found', …, { cors: false })`), every other `OPTIONS` keeps `handlePreflight()`; add `['POST', /^\/go\/contact$/, (req, env) => submitContact(req, env)]`; the `env` typedef gains `GO_EMAIL_SECRET`, `CONTACT_TO` and `GO_ALLOWED_ORIGINS`.

- [ ] **Step 3: Update the README and the reference `wrangler.toml`**

Setup gains `npx wrangler secret put GO_EMAIL_SECRET` and a `CONTACT_TO` variable. The "Email transport" section says `/go/email` needs `Authorization: Bearer <GO_EMAIL_SECRET>` and is for server code, and that a page uses `/go/contact`. A new "Other origins" paragraph says a site on another origin must be listed in `GO_ALLOWED_ORIGINS`. The file tree lists the three new modules.

- [ ] **Step 4: Run it and see it pass**

Run: `node --test tests/unit/go-reference.test.js`
Expected: PASS, 6 tests

- [ ] **Step 5: Commit**

```bash
git add admin/reference-implementations/cloudflare tests/unit/go-reference.test.js
git commit -m "fix(reference): Cloudflare worker follows the closed mail contract"
```

### Task 6: The development stub

**Files:**
- Modify: `admin/reference-implementations/dev-stub/server.mjs:98-131,258-345`, `admin/reference-implementations/dev-stub/README.md`
- Test: `tests/unit/go-reference.test.js` (add a `describe`)

- [ ] **Step 1: Write the failing test**

```js
import { spawn } from 'node:child_process';

async function startStub(env = {}) {
  const child = spawn(process.execPath, [join(REF, 'dev-stub', 'server.mjs')], { env: { ...process.env, PORT: '0', ...env } });
  let out = '';
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`the stub did not report a port: ${out}`)), 5000);
      child.stdout.on('data', (chunk) => {
        out += chunk;
        const found = /listening on http:\/\/localhost:(\d+)/.exec(out);
        if (found && found[1] !== '0') { clearTimeout(timer); resolve(Number(found[1])); }
      });
    });
    return { base: `http://localhost:${port}`, stop: () => child.kill() };
  } catch (error) {
    child.kill();
    throw error;
  }
}

describe('development stub', () => {
  const body = JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Hi', to: 'victim@example.com' });
  const json = { 'content-type': 'application/json' };

  it('keeps /go/email closed without the secret and open with it', async () => {
    const stub = await startStub({ GO_EMAIL_SECRET: 's3cr3t' });
    try {
      const message = JSON.stringify({ to: 'reader@example.com', template: 'newsletter-welcome' });
      assert.equal((await fetch(`${stub.base}/go/email`, { method: 'POST', headers: json, body: message })).status, 401);
      const ok = await fetch(`${stub.base}/go/email`, { method: 'POST', headers: { ...json, authorization: 'Bearer s3cr3t' }, body: message });
      assert.equal(ok.status, 202);
    } finally { stub.stop(); }
  });

  it('sends a contact message to its configured inbox and refuses other sites', async () => {
    const stub = await startStub({ CONTACT_TO: 'owner@dev.test' });
    try {
      const refused = await fetch(`${stub.base}/go/contact`, { method: 'POST', headers: { ...json, origin: 'https://evil.test' }, body });
      assert.equal(refused.status, 403);
      const ok = await fetch(`${stub.base}/go/contact`, { method: 'POST', headers: { ...json, origin: 'https://vb.test' }, body });
      assert.equal(ok.status, 202);
      const state = await (await fetch(`${stub.base}/go/__debug/state`)).json();
      assert.equal(state.sentEmails.at(-1).to, 'owner@dev.test');
      assert.equal(state.sentEmails.at(-1).template, 'contact-form');
    } finally { stub.stop(); }
  });
});
```

Run: `node --test tests/unit/go-reference.test.js`
Expected: FAIL after 5 seconds, "the stub did not report a port": it prints the configured `0`

- [ ] **Step 2: Change the stub**

The listen callback prints the port from `server.address().port`. Configuration is read from the environment with development defaults: `CONTACT_TO` defaults to `dev-inbox@example.test`, `GO_ALLOWED_ORIGINS` defaults to `https://vb.test`, `GO_EMAIL_SECRET` has no default. `POST /go/email` answers 401 unless the bearer value equals `GO_EMAIL_SECRET`, and refuses an unregistered template (422). `POST /go/contact` applies the same guard rule and the same validation as `functions/_lib/go/contact.js` (the stub stays a single file, so the rule is written out in it), records `{ to: CONTACT_TO, template: 'contact-form', data }` in `sentEmails`, and answers 202. `OPTIONS /go/contact` answers as `preflight` does. Responses from these two routes do not carry the wildcard CORS header; `/go/contact` names a listed origin. The endpoint list in the banner gains `/go/contact`.

- [ ] **Step 3: Update the README**

The `curl` example for `/go/email` carries `-H 'Authorization: Bearer …'` and a note that it is for server code. A `/go/contact` example is added. "Limits" says which origins may post and how to change the list.

- [ ] **Step 4: Run it and see it pass**

Run: `node --test tests/unit/go-reference.test.js`
Expected: PASS, 8 tests

- [ ] **Step 5: Commit**

```bash
git add admin/reference-implementations/dev-stub tests/unit/go-reference.test.js
git commit -m "fix(reference): the development stub follows the closed mail contract"
```

### Task 7: The Express reference implementation

**Files:**
- Modify: `admin/reference-implementations/express/src/email.js`, `src/index.js`, `README.md`
- Create: `admin/reference-implementations/express/src/guard.js`, `src/contact.js`

This kit has its own dependencies, which CI does not install, so it is verified by hand.

- [ ] **Step 1: Change the routers**

`src/guard.js` exports `guard(req)` with the rule from task 1, reading `req.method`, `req.get('sec-fetch-site')`, `req.get('origin')`, `req.get('host')` and `process.env.GO_ALLOWED_ORIGINS`, and returning the same shape. `src/email.js`: the route answers 401 (envelope, `WWW-Authenticate: Bearer`) unless the bearer value equals `process.env.GO_EMAIL_SECRET`, compared with `crypto.timingSafeEqual` on SHA-256 digests, and refuses an unregistered template and a `to` that is not a single address with 422; the sending code moves into an exported `queueEmail(store, { to, template, data })`. `src/contact.js` exports `contactRouter(store)`: `POST /` runs `guard`, needs `process.env.CONTACT_TO` (503), validates the four fields with the limits and messages of task 3, answers problem JSON on failure, and calls `queueEmail(store, { to: process.env.CONTACT_TO, template: 'contact-form', data })`. In `src/index.js`, `cors({ origin: '*' })` stays for the read endpoints, and `/go/email` and `/go/contact` are mounted after `express.json` and before `cors`, so they do not get it; `/go/contact` answers its own preflight. The endpoint list in the banner gains `/go/contact`.

- [ ] **Step 2: Verify by hand**

```bash
cd admin/reference-implementations/express && npm install
PORT=3020 GO_EMAIL_SECRET=s3cr3t CONTACT_TO=owner@dev.test node src/index.js &
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3020/go/email -H 'content-type: application/json' -d '{"to":"a@example.com","template":"contact-form"}'
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3020/go/email -H 'content-type: application/json' -H 'authorization: Bearer s3cr3t' -d '{"to":"a@example.com","template":"contact-form"}'
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3020/go/contact -H 'content-type: application/json' -H 'origin: https://evil.test' -d '{"name":"Ada","email":"ada@example.com","message":"Hi"}'
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3020/go/contact -H 'content-type: application/json' -d '{"name":"Ada","email":"ada@example.com","message":"Hi","to":"victim@example.com"}'
curl -s localhost:3020/go/__debug/state
```

Expected, in order: `401`, `202`, `403`, `202`, and a state dump whose last email has `"to":"owner@dev.test"`. Stop the server afterwards with `kill %1`.

- [ ] **Step 3: Update the README**

As in task 5, step 3, for this kit's variables. The `curl` examples match step 2. The sentence about locking CORS down before deploying now refers to the read endpoints only.

- [ ] **Step 4: Commit**

```bash
git add admin/reference-implementations/express/src admin/reference-implementations/express/README.md
git commit -m "fix(reference): Express app follows the closed mail contract"
```

### Task 8: The published contract

**Files:**
- Modify: `site/src/pages/docs/extensibility/service-contracts.html:20-43,85-86,165-201`, `site/src/pages/docs/extensibility/go-convention.html:24,36`, `site/src/pages/docs/extensibility/vb-service.html:19,37,82`, `wrangler.toml:35-41`, `CHANGELOG.md`

- [ ] **Step 1: Rewrite the mail sections of the service contracts page**

Replace the `/go/email` section with two sections.

"/go/contact: Contact form" states: it is the endpoint a page calls; `POST /go/contact` takes `{ "name", "email", "subject", "message" }` (subject optional; the limits from `CONTACT_LIMITS`); the recipient is the server's `CONTACT_TO` and nothing in the request can change it; the response is `202 { "status": "queued", "id": "msg_xyz" }`; an invalid request gets `422` with `Content-Type: application/problem+json` and the body from task 3's test; a request from another site gets `403` unless its origin is in `GO_ALLOWED_ORIGINS`; an endpoint with no `CONTACT_TO` answers `503`.

"/go/email: Internal mail sender" states: it is for server code only and must never be called from a page; it requires `Authorization: Bearer <GO_EMAIL_SECRET>` and answers `401` without it; the request and response shapes are unchanged; an unregistered template or a recipient that is not a single address gets `422`. The template table stays, and its "Used by" column for `contact-form` reads "`/go/contact`".

In "Common conventions", the authentication item gains: "`/go/email` is the exception: it requires a server secret." In "Error response", add: "`/go/contact` answers a form, so its errors are RFC 9457 problem details." On line 86, "`email` (via `/go/email`)" becomes "`email` (sent later by the server, to the address stored with the subscription)". In "Reference implementations", the development stub no longer has "Wide-open CORS": it accepts contact posts from `https://vb.test` by default.

- [ ] **Step 2: Update the two pages that show a page calling the mail endpoint**

`go-convention.html` line 24: the diagram becomes `Component → VBService('contact') → /go/contact → [your worker] → Sendgrid | Postmark | SES | self-hosted`. Line 36: the `/go/email` row reads "Internal mail sender (server code only)", and a `/go/contact` row is added: "Contact form". The `VBService.resolve('email')` examples on lines 85 to 99 use `'contact'` and its paths.

`vb-service.html` line 19: the role list reads `notify`, `contact`, `newsletter`. Line 37: the per-role example uses `notify`. Line 82: the row is `contact` with the same link.

- [ ] **Step 3: Document the configuration in `wrangler.toml`**

Replace the comment block on lines 35 to 41 with one that names all five settings: `RESEND_API_KEY` and `RESEND_FROM` (the transport), `GO_EMAIL_SECRET` (without it `/go/email` answers 401), `CONTACT_TO` (without it `/go/contact` answers 503), and `GO_ALLOWED_ORIGINS` (empty by default). Each is set with `wrangler pages secret put <NAME>`.

- [ ] **Step 4: Add the changelog entries**

Under `## [Unreleased]`, add a `### Security` heading with: "**`/go/email` no longer sends for a browser (breaking).** It accepted a recipient from any caller, so a deployment with a mail key was an open relay. It now requires a server secret (`GO_EMAIL_SECRET`). Contact forms use the new `/go/contact`, which sends only to the address in the server's `CONTACT_TO`. `data-vb-email-to` is removed, `data-vb-email-form` is now a boolean attribute, and the three reference implementations follow the same contract." Under `### Added`: "**`/go/contact`**, with field limits, RFC 9457 errors and a cross-site check (`GO_ALLOWED_ORIGINS`)."

- [ ] **Step 5: Check that no page tells a browser to call the internal sender**

Run: `grep -rn "VBService('email')\|data-vb-email-to" site/src demos src --include='*.html' --include='*.js'`
Expected: no output

- [ ] **Step 6: Commit**

```bash
git add site/src/pages/docs/extensibility wrangler.toml CHANGELOG.md
git commit -m "docs(go): contact endpoint and internal mail sender contracts"
```

### Task 9: Ship Part A

- [ ] **Step 1: Build and run every CI gate**

```bash
npm run build
npm test && npm run typecheck && npm run lint:js && npm run lint:html && npm run lint:doc-classes && npm run conformance
npm run validate:api && npm run check:api-drift && npm run lint:theme-tokens && npm run budget && npm run check:links
npm run test:components
```

Expected: every command exits 0. Read the Playwright output for the word `failed`, not only the last line. If `npm run budget` fails, raise the limit with a dated comment.

- [ ] **Step 2: Commit what the build regenerated**

```bash
git status --short
git add dist site/data src/htmlvalidate
git commit -m "build: rebuild CDN bundles, llms docs and site data"
```

Stage only files the build produced. Leave the five untracked user files.

- [ ] **Step 3: Push and watch CI**

```bash
git fetch -q origin && [ -z "$(git log --oneline HEAD..origin/main)" ] && git push -q origin work/next work/next:main
```

Wait for the CI run of the pushed commit. Expected: `quality-gate`, `quality-report` and `promote` succeed, `origin/production` is at the pushed commit, and `wrangler pages deployment list` shows a production deployment for it.

- [ ] **Step 4: Check the live endpoints**

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://vanilla-breeze.com/go/email -H 'content-type: application/json' -d '{"to":"nobody@example.com","template":"contact-form"}'
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://vanilla-breeze.com/go/contact -H 'content-type: application/json' -d '{"name":"Check","email":"check@example.com","message":"Check"}'
```

Expected: `401`, then `503`. Neither request stores anything.

- [ ] **Step 5: Close the issue**

```bash
bd close rxwfy --reason="/go/email needs a server secret; /go/contact sends to CONTACT_TO only; contract, client utility and the three reference implementations changed"
git add .beads/issues.jsonl && git commit -m "chore(beads): close rxwfy" && git push -q origin work/next work/next:main
```

### Changes made in the Part A review

An independent review of tasks 1 to 8 found no critical problem and led to these changes. Where they differ from the task text above, the code and its tests are right and the task text is the record of the first intent.

- **No delivery, no acceptance.** The plan had `/go/contact` answer 202 and record the message when no mail transport was configured. A visitor was then told "Sent" for a message nobody would read, which ground rule 7 does not allow. Now `queueEmail` answers 503 without a transport, `/go/contact` is closed (503) until it has both an inbox and a way to deliver, and record-only mode has to be asked for by name: `GO_EMAIL_RECORD_ONLY=1`.
- **Problem titles are the HTTP status phrases** (RFC 9457, section 4.2.1), with the specifics in `detail`. The helper is `problem(status, { detail, errors, headers })`.
- **The utility shows the server's field messages** in `[data-vb-email-status]`, and the documented markup carries `maxlength` on each field. The server checks more than the browser does, so "try again" was all a visitor saw for an address the server would never accept.
- **`GO_EMAIL_SECRET` shorter than 16 characters counts as unset**, and white space around it and around `CONTACT_TO` is ignored.
- **`GO_ALLOWED_ORIGINS`** accepts a list as well as text, reduces each entry to its origin, and ignores `null` and anything that is not a URL.
- **One address means one address:** no list, no display name, no Unicode line break or invisible character. Field limits count characters, not UTF-16 units.
- **Storage and rendering faults:** the audit record of a sent message is best-effort, and data that does not fit a template is a 422, not a 502.
- **The Express kit** answers a body its parser refuses with a problem response, checks the secret before reading anything, and mounts its debug route only with `GO_DEBUG=1`. The stub reads an oversized body to the end before answering and no longer offers its debug state to other origins.
- **Tests** now cover the deployed route files, an unset secret in each kit, look-alike origins, CORS on error responses and the audit expiry. Each was checked by breaking the code and seeing the test fail.
- **Documentation:** the contract page no longer describes mail to an address a visitor typed as something the server sends; it says the cross-site check is not spam protection; the binding name `VB_GO_KV` in the Cloudflare README is corrected to `VB_KV`.

Left for the owner: a rate limit or bot check on `/go/contact`, a `Reply-To` header for the visitor's address, and running the Express kit's tests in CI (its lockfile is not tracked).

---

# Part B: fix what is broken

Start: `bd update xbxgf --claim`, `bd update u2350 --claim`, `bd update i07ae --claim`.

A Playwright spec in this part posts to `/__form/*` on the real test server. Playwright reuses a server already listening on port 8123, so stop any that was started before task 10.

### Task 10: A test back end, and one request per submission (V1)

**Files:**
- Create: `scripts/test-server-forms.mjs`, `tests/components/form-coordinator-outcomes.spec.js`
- Modify: `scripts/test-server.mjs:80-82`, `src/lib/form-coordinator.js:608-616`
- Test: `tests/unit/test-server-forms.test.js`

**Interfaces:**
- Produces: `handleFormRoute(req, res)` returning `true` when the path is one of its routes. Every route answers any method and sends `cache-control: no-store`.

| Path | Answer |
| --- | --- |
| `/__form/ok` | 200 `text/plain`, body `ok` |
| `/__form/slow?ms=N` | as `ok`, after `N` milliseconds (default 400) |
| `/__form/redirect` | 303 with `Location: /__form/landed` |
| `/__form/landed` | 200 `text/html`: `<!doctype html><title>Landed</title><h1 id="landed">Landed</h1>` |
| `/__form/invalid` | 422 `application/json`: `{"errors":{"email":"That address is already registered.","code":"That code has expired.","plan":"Choose a plan.","token":"Your session has expired.","_form":"We could not save your details."}}` |
| `/__form/error` | 500 `text/plain`, body `Server error` |
| `/__form/hang` | never answers |

- [ ] **Step 1: Write the failing unit test for the routes**

```js
// @ts-nocheck -- node:http address() union
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { handleFormRoute } from '../../scripts/test-server-forms.mjs';

let server; let base;
before(async () => {
  server = createServer((req, res) => {
    if (!handleFormRoute(req, res)) { res.writeHead(404); res.end('static'); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

const post = (path, init = {}) => fetch(`${base}${path}`, { method: 'POST', body: 'a=1', ...init });

describe('test server form routes', () => {
  it('answers ok to any method', async () => {
    for (const method of ['GET', 'POST', 'PUT']) {
      const res = await fetch(`${base}/__form/ok`, { method, body: method === 'GET' ? undefined : 'a=1' });
      assert.equal(res.status, 200);
      assert.equal(await res.text(), 'ok');
    }
  });
  it('redirects with 303 to the landing page', async () => {
    const res = await post('/__form/redirect', { redirect: 'manual' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/__form/landed');
    assert.match(await (await fetch(`${base}/__form/landed`)).text(), /<h1 id="landed">Landed<\/h1>/);
  });
  it('answers 422 with a field error map', async () => {
    const res = await post('/__form/invalid');
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys((await res.json()).errors), ['email', 'code', 'plan', 'token', '_form']);
  });
  it('answers 500', async () => {
    assert.equal((await post('/__form/error')).status, 500);
  });
  it('delays slow by the ms parameter', async () => {
    const start = Date.now();
    await post('/__form/slow?ms=150');
    assert.ok(Date.now() - start >= 140);
  });
  it('never answers hang', async () => {
    const outcome = await post('/__form/hang', { signal: AbortSignal.timeout(300) }).then(() => 'answered', () => 'gave up');
    assert.equal(outcome, 'gave up');
  });
  it('leaves other paths to the static server', async () => {
    assert.equal((await fetch(`${base}/docs/`)).status, 404);
  });
});
```

Run: `node --test tests/unit/test-server-forms.test.js`
Expected: FAIL, `Cannot find module … scripts/test-server-forms.mjs`

- [ ] **Step 2: Implement the routes and mount them**

`scripts/test-server-forms.mjs` exports `handleFormRoute`. In `scripts/test-server.mjs`, the request handler starts with `if (handleFormRoute(req, res)) return;`.

Run: `node --test tests/unit/test-server-forms.test.js`
Expected: PASS, 7 tests

- [ ] **Step 3: Write the failing behaviour test for V1**

`tests/components/form-coordinator-outcomes.spec.js`:

```js
/**
 * data-submit="fetch": what the form does with each kind of answer.
 * Posts go to /__form/* on scripts/test-server.mjs, so redirects, error
 * statuses and a server that never answers are real.
 * Tests the working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { loadForm, recordRequests } from '../support/form-page.js';

/** A fetch-mode form with one field and an authored success message. */
const form = (action, attrs = 'method="post"') => `
  <form data-validate data-submit="fetch" action="${action}" ${attrs}>
    <label for="t">Title</label><input id="t" name="title" value="Hello">
    <button type="submit" id="go">Save</button>
    <p data-form-success hidden>Saved.</p>
  </form>`;

const sentLines = (sent) => sent.map((r) => `${r.method} ${r.path}${r.search}`);

test.describe('V1: one request per submission', () => {
  test('Enter twice and a second button send one request (Review Focus 1)', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/slow?ms=400').replace('<p data-form-success',
      '<button type="submit" id="alt" formaction="/__form/slow?ms=400&amp;alt=1">Save a copy</button><p data-form-success'));
    await page.focus('#t');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.click('#alt');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sentLines(sent)).toEqual(['POST /__form/slow?ms=400']);
  });

  test('the form can be sent again once the first request has settled', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/error'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'network');
    await page.click('#go');
    await expect.poll(() => sent.length).toBe(2);
  });
});
```

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js --project=desktop`
Expected: the first test FAILS with three requests; the second passes.

- [ ] **Step 4: Add the guard to the submit listener**

In `src/lib/form-coordinator.js`, after the `BYPASS` check and `e.preventDefault()`, a form that has `data-submitting` returns at once: before `resetStatus`, validation and `vb:beforesubmit`.

- [ ] **Step 5: Run the spec and see it pass**

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js --project=desktop`
Expected: PASS, 2 tests

- [ ] **Step 6: Document and commit**

In `site/src/pages/docs/elements/native/form.html`, the `fetch` row of the submit modes table (line 287) gains: "While `data-submitting` is set, further submits of the form are ignored."

```bash
git add scripts/test-server-forms.mjs scripts/test-server.mjs tests/unit/test-server-forms.test.js tests/components/form-coordinator-outcomes.spec.js src/lib/form-coordinator.js site/src/pages/docs/elements/native/form.html
git commit -m "fix(form): fetch mode sends one request per submission"
```

### Task 11: An unsupported method or encoding is an error (V2)

**Files:**
- Modify: `src/lib/form-coordinator.js:457-534`, `site/src/pages/docs/elements/native/form.html:287`
- Test: `tests/components/form-coordinator-outcomes.spec.js` (add a `describe`)

- [ ] **Step 1: Write the failing test**

```js
test.describe('V2: an unsupported method or encoding is an error, not a silent change', () => {
  for (const [name, attrs, button, said] of [
    ['method="put"', 'method="put"', '', /cannot send method="put"/],
    ['formmethod="delete" on the button', 'method="post"', 'formmethod="delete"', /cannot send method="delete"/],
    ['method="dialog"', 'method="dialog"', '', /cannot send method="dialog"/],
    ['enctype="application/json"', 'method="post" enctype="application/json"', '', /cannot send enctype="application\/json"/],
    ['formenctype="application/json" on the button', 'method="post"', 'formenctype="application/json"', /cannot send enctype="application\/json"/],
  ]) {
    test(`${name}: nothing is sent and the form says so`, async ({ page }) => {
      const sent = recordRequests(page);
      const logged = [];
      page.on('console', (m) => { if (m.type() === 'error') logged.push(m.text()); });
      await loadForm(page, `<form data-validate data-submit="fetch" action="/__form/ok" ${attrs}>
        <label for="t">Title</label><input id="t" name="title" value="Hello">
        <button type="submit" id="go" ${button}>Save</button>
      </form>`);
      await page.click('#go');
      await expect(page.locator('[data-form-error]')).toBeVisible();
      await expect(page.locator('[data-form-error]')).toHaveText('Something went wrong. Please try again.');
      await expect(page.locator('form')).toHaveAttribute('data-error', 'network');
      await expect(page.locator('form')).not.toHaveAttribute('data-submitting');
      await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled');
      await expect(page.locator('#t')).toHaveValue('Hello');
      expect(sent).toEqual([]);
      expect(logged.some((line) => said.test(line))).toBe(true);
    });
  }

  test('a GET form ignores enctype, as the browser does', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/ok', 'method="get" enctype="application/json"'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sentLines(sent)).toEqual(['GET /__form/ok?title=Hello']);
  });
});
```

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js --project=desktop -g V2`
Expected: the five parameterised tests FAIL (a POST is sent); the GET test passes.

- [ ] **Step 2: Check the method and the encoding before anything is sent**

In `fetchSubmit`, read the authored values as attributes, trimmed and lower-cased: the method is the submitter's `formmethod`, else the form's `method`, else `post`; for a POST the encoding is the submitter's `formenctype`, else the form's `enctype`, else `multipart/form-data`. A method other than `get` or `post`, or a POST encoding outside `application/x-www-form-urlencoded`, `multipart/form-data` and `text/plain`, stops the submission before `data-submitting` is set: call `showNetworkError(form)` and `console.error` with the element that carries the value (the submitter when it authored it, else the form) and one of:

```
[form-coordinator] data-submit="fetch" cannot send method="<value>". Nothing was sent.
[form-coordinator] data-submit="fetch" cannot send enctype="<value>". Nothing was sent.
```

The `enctype()` helper is replaced by this reading, since the IDL property maps an unknown value to urlencoded.

- [ ] **Step 3: Run the spec and see it pass**

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js tests/components/form-coordinator-submitter.spec.js --project=desktop`
Expected: PASS, including the existing encoding tests

- [ ] **Step 4: Document and commit**

In `form.html` line 287, after the sentence about the method: "Any other method, and any encoding other than the three HTML defines, is an error: nothing is sent, the form-level error is shown and the console names the element."

```bash
git add src/lib/form-coordinator.js tests/components/form-coordinator-outcomes.spec.js site/src/pages/docs/elements/native/form.html
git commit -m "fix(form): fetch mode refuses a method or encoding it cannot send"
```

### Task 12: Every server error is visible (V3)

**Files:**
- Modify: `src/lib/form-coordinator.js:395-417,517-563`, `src/custom-elements/form-field/styles.css:573-581`, `site/src/pages/docs/elements/native/form.html:301-302`
- Test: `tests/components/form-coordinator-outcomes.spec.js` (add a `describe`)

**Interfaces:**
- Produces, inside the coordinator: `showFormError(form, messages = [])`, which shows the form-level region with the given messages one per line, or with the authored text (else the `data-message-network` text) when there are none. `showNetworkError(form)` becomes `form.dataset.error = 'network'` followed by `showFormError(form)`.

- [ ] **Step 1: Write the failing test**

```js
const UPGRADED = 'form[data-vb-enhanced] form-field[data-upgraded]';
const INVALID = (head = '') => `<form data-validate data-submit="fetch" action="/__form/invalid" method="post">${head}
  <form-field><label for="email">Email</label><input id="email" name="email" type="email" value="a@example.com"><output class="error"></output></form-field>
  <label for="code">Code</label><input id="code" name="code" value="1234">
  <fieldset><legend>Plan</legend>
    <label><input type="radio" name="plan" value="a" checked> A</label>
    <label><input type="radio" name="plan" value="b"> B</label>
  </fieldset>
  <input type="hidden" name="token" value="t-1">
  <button type="submit" id="go">Save</button>
</form>`;

test.describe('V3: every server error is visible', () => {
  test('with no summary, each message is at its field or in the form-level region (Review Focus 3)', async ({ page }) => {
    await loadForm(page, INVALID(), UPGRADED);
    await page.click('#go');
    const region = page.locator('[data-form-error]');
    await expect(region).toBeVisible();
    await expect(region).toHaveAttribute('role', 'alert');
    await expect(region).toContainText('Code: That code has expired.');
    await expect(region).toContainText('Plan: Choose a plan.');
    await expect(region).toContainText('Your session has expired.');
    await expect(region).toContainText('We could not save your details.');
    await expect(region).not.toContainText('already registered');
    await expect(region).toBeInViewport();
    await expect(page.locator('form-field')).toContainText('That address is already registered.');
    await expect(page.locator('#code')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[name="plan"]').first()).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('form')).toHaveAttribute('data-error', '');
    await expect(page.locator('#email')).toBeFocused();
  });

  test('with a summary, messages for controls are listed there and the rest in the form-level region', async ({ page }) => {
    await loadForm(page, INVALID(`<section data-form-summary role="alert" tabindex="-1" hidden>
      <h2 data-summary-heading>Fix</h2><ul data-summary-list></ul></section>`), UPGRADED);
    await page.click('#go');
    const summary = page.locator('[data-form-summary]');
    await expect(summary).toBeVisible();
    await expect(summary).toContainText('That address is already registered.');
    await expect(summary).toContainText('Code: That code has expired.');
    await expect(summary).toContainText('Plan: Choose a plan.');
    await expect(summary).toBeFocused();
    await expect(page.locator('[data-form-error]')).toHaveText('Your session has expired. We could not save your details.');
  });

  test('editing a field clears its message, and the authored error text returns for a later failure', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, INVALID('<p data-form-error role="alert" hidden>We could not send your message.</p>'), UPGRADED);
    await page.click('#go');
    await expect(page.locator('[data-form-error]')).toContainText('We could not save your details.');
    await page.fill('#email', 'b@example.com');
    await page.fill('#code', '5678');
    await page.check('[name="plan"][value="b"]');
    await expect(page.locator('#code')).not.toHaveAttribute('aria-invalid');
    await page.evaluate(() => { document.querySelector('form').action = '/__form/error'; });
    await page.click('#go');
    await expect(page.locator('[data-form-error]')).toHaveText('We could not send your message.');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'network');
    expect(sent.map((r) => r.path)).toEqual(['/__form/invalid', '/__form/error']);
  });
});
```

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js --project=desktop -g V3`
Expected: FAIL: no `[data-form-error]` appears

- [ ] **Step 2: Rewrite `mapServerErrors` and add `showFormError`**

`errors` must be a plain object; anything else falls to the generic failure. Each entry is handled by the first rule that fits, and the entries are taken in the order of the object:

1. A control with that name is owned by an upgraded `<form-field>`: `setError(message)` on it, cleared on its next `input`, as today.
2. A control with that name can be validated (`willValidate` is true): it gets `setCustomValidity(message)` and `aria-invalid="true"` and joins `MARKED`; the next `input` or `change` on a control of that name clears the custom validity. For a radio group the first radio carries it. When the form has no summary, `"<label>: <message>"` is added to the form-level list, with the label from `getLabelText`.
3. Anything else (a hidden or disabled control, or a name no control has): the message is added to the form-level list as it is.

Then `form.dataset.error = ''`; the summary is updated and focused when there is one, otherwise the first invalid control is focused; and `showFormError(form, list)` runs when the list is not empty. If no rule produced anything, the generic failure is shown.

`showFormError` keeps the region's authored text in a `WeakMap` the first time it runs, writes the messages joined with `\n` (or the authored text, or the `data-message-network` text), removes `hidden`, and calls `scrollIntoView({ block: 'nearest' })`. Add `white-space: pre-line;` to the `[data-form-error]` rule in `styles.css`.

- [ ] **Step 3: Run the spec and see it pass**

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js tests/components/form-validation.spec.js --project=desktop`
Expected: PASS

- [ ] **Step 4: Document and commit**

In `form.html`, replace the "Server field errors" item (line 301): the same JSON shape; a message for a control inside `<form-field>` goes to that field; a message for any other control marks it invalid and is listed in the summary, or in `[data-form-error]` when the form has no summary; a message for a name with no control, such as `_form`, goes to `[data-form-error]`. Always text, never HTML.

```bash
git add src/lib/form-coordinator.js src/custom-elements/form-field/styles.css tests/components/form-coordinator-outcomes.spec.js site/src/pages/docs/elements/native/form.html
git commit -m "fix(form): show every server error, at its field or for the form"
```

### Task 13: A success always says so (V13)

**Files:**
- Modify: `src/lib/form-coordinator.js:39-46,419-438`, `src/custom-elements/form-field/styles.css:557-564`, `site/src/pages/docs/elements/native/form.html:300,344-346,552-566`
- Test: `tests/components/form-coordinator-outcomes.spec.js` (add a `describe`)

- [ ] **Step 1: Write the failing test**

```js
const BARE = (attrs = '') => `<form data-validate data-submit="fetch" action="/__form/ok" method="post" ${attrs}>
  <label for="t">Title</label><input id="t" name="title" value="Hello">
  <button type="submit" id="go">Save</button>
</form>`;

test.describe('V13: a success always says so', () => {
  test('with no success element, a status message appears and the form stays', async ({ page }) => {
    await loadForm(page, BARE());
    await page.click('#go');
    const status = page.locator('[data-form-success]');
    await expect(status).toHaveText('Sent. Thank you.');
    await expect(status).toBeVisible();
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toHaveAttribute('data-vb-generated', '');
    await expect(page.locator('#t')).toBeVisible();
    await expect(page.locator('#go')).toBeFocused();
  });

  test('data-message-success replaces the default text', async ({ page }) => {
    await loadForm(page, BARE('data-message-success="Gespeichert."'));
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toHaveText('Gespeichert.');
  });

  test('the next submit clears the message, and the next success shows it again', async ({ page }) => {
    await loadForm(page, BARE().replace('/__form/ok', '/__form/slow?ms=300'));
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toHaveText('Sent. Thank you.');
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toBeHidden();
    await expect(page.locator('[data-form-success]')).toHaveText('Sent. Thank you.');
    await expect(page.locator('[data-form-success]')).toBeVisible();
  });

  test('an authored success element still replaces the form and takes focus', async ({ page }) => {
    await loadForm(page, form('/__form/ok'));
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toBeFocused();
    await expect(page.locator('#t')).toBeHidden();
  });

  test('a success element nested in a wrapper is shown without blanking the form', async ({ page }) => {
    await loadForm(page, BARE().replace('</form>', '<footer><p data-form-success hidden>Saved.</p></footer></form>'));
    await page.click('#go');
    await expect(page.locator('[data-form-success]')).toBeVisible();
    await expect(page.locator('#t')).toBeVisible();
  });
});
```

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js --project=desktop -g V13`
Expected: the first three and the last FAIL (no success element, or a blank form); the authored one passes.

- [ ] **Step 2: Change the two success rules in `styles.css`**

```css
/* Success: an authored message that is a child of the form replaces the
   form's content once it is shown. A generated status message, or one
   nested deeper, leaves the form in place. */
form[data-success]:has(> [data-form-success]:not([hidden], [data-vb-generated])) > :not([data-form-success]) {
  display: none;
}

form[data-success] [data-form-success]:not([hidden]) {
  display: block;
}
```

- [ ] **Step 3: Generate a status message when none is authored**

`DEFAULTS` gains `'data-message-success': 'Sent. Thank you.'`. In `showSuccess`, a form with no `[data-form-success]` gets `<p data-form-success data-vb-generated role="status" hidden>` appended once, and reused afterwards. To show it: remove `hidden`, then set its text on the next animation frame, from `text(form, null, 'data-message-success')`. Focus is not moved. The authored path is unchanged. `resetStatus` empties the text of a generated element when it hides it, so the next success is announced again.

- [ ] **Step 4: Run the spec and see it pass**

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js tests/components/form-validation.spec.js --project=desktop`
Expected: PASS

- [ ] **Step 5: Document and commit**

In `form.html`: the "Success" item (line 300) says the swap happens when `[data-form-success]` is a child of the form, and that with none authored a `role="status"` message is added at the end of the form and the form stays; the translation table (after line 346) gains a `data-message-success` row with the default "Sent. Thank you." and the note "generated `[data-form-success]` only"; the CSS shown at lines 552 to 566 matches step 2.

```bash
git add src/lib/form-coordinator.js src/custom-elements/form-field/styles.css tests/components/form-coordinator-outcomes.spec.js site/src/pages/docs/elements/native/form.html
git commit -m "fix(form): a fetch success without a success element says so and keeps the form"
```

### Task 14: A redirect is followed by the page (V5)

**Files:**
- Modify: `src/lib/form-coordinator.js:485-534,688-709`, `site/src/pages/docs/elements/native/form.html:298-304`
- Test: `tests/components/form-coordinator-outcomes.spec.js` (add a `describe`)

- [ ] **Step 1: Write the failing test**

```js
test.describe('V5: a redirect is followed by the page', () => {
  test('the user lands on the page the server named, after one POST', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, form('/__form/redirect'));
    await Promise.all([page.waitForURL('**/__form/landed'), page.click('#go')]);
    await expect(page.locator('#landed')).toBeVisible();
    expect(sent.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual(['/__form/redirect']);
  });

  test('until the page is left, the form stays in its sending state and shows no success message', async ({ page }) => {
    const sent = recordRequests(page);
    await page.route('**/__form/landed', async (route) => {
      if (route.request().isNavigationRequest()) await new Promise((resolve) => setTimeout(resolve, 600));
      await route.continue();
    });
    await loadForm(page, form('/__form/redirect'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    await expect(page.locator('form')).toHaveAttribute('data-submitting', '');
    await expect(page.locator('[data-form-success]')).toBeHidden();
    await expect(page.locator('#t')).toBeVisible();
    await page.focus('#t');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/__form/landed');
    expect(sent.filter((r) => r.method === 'POST').length).toBe(1);
  });

  test('a page restored from the back/forward cache has a usable form (Review Focus 2)', async ({ page }) => {
    await loadForm(page, form('/__form/hang'));
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-submitting', '');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await expect(page.locator('form')).not.toHaveAttribute('data-submitting');
    await expect(page.locator('#go')).not.toHaveAttribute('aria-disabled');
  });
});
```

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js --project=desktop -g V5`
Expected: FAIL: the page never reaches `/__form/landed`

- [ ] **Step 2: Navigate when the response was redirected**

In `fetchSubmit`, straight after the response arrives: when `response.redirected` is true, set `form.dataset.success = ''`, call `location.assign(response.url)` and return. `finish()` is not called on this path, so the form keeps `data-submitting` and the in-flight guard until the page is left; `showSuccess` is not called, so no success element is shown.

Keep each form's `finish` function in a `WeakMap` while its request is pending. In `initFormCoordinator`, one `pageshow` listener on `window` acts when `event.persisted` is true: for every `form[data-submitting]` it calls that form's `finish` and removes `data-success`.

- [ ] **Step 3: Run the spec and see it pass**

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js --project=desktop`
Expected: PASS

- [ ] **Step 4: Document and commit**

In `form.html`, add an item to "Fetch results": "**Redirect:** when the server answers with a redirect, the page goes to that address, as it would for a native form. The form stays in its sending state until the page is left."

```bash
git add src/lib/form-coordinator.js tests/components/form-coordinator-outcomes.spec.js site/src/pages/docs/elements/native/form.html
git commit -m "fix(form): fetch mode goes to the page a redirect names"
```

### Task 15: `data-submit` works without `data-validate` (V6)

**Files:**
- Create: `src/lib/form-coordinated.js`
- Modify: `src/lib/form-coordinator.js:585-589,688-708`, `src/utils/loading-button-init.js:150-158`, `src/lib/wizard.js:477-479,489-490`, `site/src/pages/docs/elements/native/form.html:268-290`
- Test: `tests/components/form-coordinator-outcomes.spec.js` (add a `describe`)

**Interfaces:**
- Produces: `COORDINATED = 'form[data-validate], form[data-submit]'` and `isCoordinated(form)` returning a boolean, from `src/lib/form-coordinated.js`. The module imports nothing, so a lazily loaded utility can import it without pulling in the coordinator.

- [ ] **Step 1: Write the failing test**

```js
test.describe('V6: data-submit works without data-validate', () => {
  test('fetch: the browser validates, then one request is sent', async ({ page }) => {
    const sent = recordRequests(page);
    await loadForm(page, `<form data-submit="fetch" action="/__form/ok" method="post">
      <label for="t">Title</label><input id="t" name="title" required>
      <button type="submit" id="go">Save</button>
    </form>`);
    expect(await page.locator('form').evaluate((f) => f.noValidate)).toBe(false);
    await page.click('#go');
    await page.waitForTimeout(200);
    expect(sent).toEqual([]);
    await expect(page.locator('form')).not.toHaveAttribute('data-error');
    await page.fill('#t', 'Hello');
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    expect(sentLines(sent)).toEqual(['POST /__form/ok']);
  });

  test('event: vb:submit fires once with the form data', async ({ page }) => {
    await loadForm(page, `<form data-submit="event" action="/x">
      <label for="t">Title</label><input id="t" name="title" value="Hello">
      <button type="submit" id="go">Save</button></form>`);
    await page.evaluate(() => {
      window.__got = [];
      document.querySelector('form').addEventListener('vb:submit', (e) => window.__got.push(Object.fromEntries(e.detail)));
    });
    await page.click('#go');
    await expect.poll(() => page.evaluate(() => window.__got)).toEqual([{ title: 'Hello' }]);
  });

  test('a loading button follows the request and ignores a cancelled submission', async ({ page }) => {
    await loadForm(page, `<form data-submit="fetch" action="/__form/slow?ms=300" method="post">
      <label for="t">Title</label><input id="t" name="title" value="Hello">
      <button type="submit" id="go" data-loading="Saving">Save</button></form>`);
    await page.evaluate(() => {
      document.querySelector('form').addEventListener('vb:beforesubmit', (e) => { if (!window.__allow) e.preventDefault(); });
    });
    await page.click('#go');
    await page.waitForTimeout(100);
    await expect(page.locator('#go')).not.toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => { window.__allow = true; });
    await page.click('#go');
    await expect(page.locator('#go')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    await expect(page.locator('#go')).not.toHaveAttribute('aria-busy', 'true');
  });

  test('a wizard with data-submit completes once', async ({ page }) => {
    await loadForm(page, `<form data-wizard data-submit action="/__form/landed" method="get">
      <fieldset data-wizard-step><legend>A</legend><label for="a">A</label><input id="a" name="a" value="x"></fieldset>
    </form>`, 'form[data-wizard-enhanced][data-vb-enhanced]');
    await page.evaluate(() => {
      sessionStorage.setItem('completes', '0');
      document.querySelector('form').addEventListener('wizard:complete', () => {
        sessionStorage.setItem('completes', String(Number(sessionStorage.getItem('completes')) + 1));
      });
    });
    await Promise.all([
      page.waitForURL('**/__form/landed?**'),
      page.locator('form [type="submit"]').filter({ visible: true }).click(),
    ]);
    expect(await page.evaluate(() => sessionStorage.getItem('completes'))).toBe('1');
  });
});
```

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js --project=desktop -g V6`
Expected: FAIL: the forms are never enhanced, so `loadForm` times out after 5 seconds

- [ ] **Step 2: Create the shared selector and use it in three places**

`src/lib/form-coordinated.js` as in Interfaces. The coordinator enhances every form matching `COORDINATED` (the initial query and both observer checks) and sets `novalidate` only on a form that has `data-validate`. `loading-button-init.js` line 158 returns early for `isCoordinated(form)`. `wizard.js` uses `isCoordinated(this.#form)` on lines 479 and 490; line 444 keeps its `data-validate` test, because it is about who set `novalidate`. Update the comment blocks beside each.

- [ ] **Step 3: Run the form specs and see them pass**

Run: `npx playwright test tests/components/form-coordinator-outcomes.spec.js tests/components/form-coordinator-submitter.spec.js tests/components/form-validation.spec.js --project=desktop`
Expected: PASS

- [ ] **Step 4: Document and commit**

In `form.html`, under "Submit modes (data-submit)", add before the table: "`data-submit` also works on its own. Without `data-validate` the browser shows its own validation messages; once the form is valid, `vb:beforesubmit` and the chosen mode run as below. The error summary, `data-match` messages and checkbox-group limits need `data-validate`."

```bash
git add src/lib/form-coordinated.js src/lib/form-coordinator.js src/utils/loading-button-init.js src/lib/wizard.js tests/components/form-coordinator-outcomes.spec.js site/src/pages/docs/elements/native/form.html
git commit -m "fix(form): data-submit works without data-validate"
```

### Task 16: The email and newsletter utilities yield to validation (V8)

**Files:**
- Modify: `src/utils/email-form-init.js:126-130`, `src/utils/newsletter-form-init.js:226-230`, `site/src/pages/docs/attributes/data-vb-email-form.html`, `site/src/pages/docs/attributes/data-vb-newsletter-form.html`
- Test: `tests/components/email-newsletter-forms.spec.js` (add a `describe`)

**Interfaces:**
- Consumes: `isCoordinated(form)` from task 15; `CONTACT`, `fillContact`, `accept` and `EMAIL_READY` from task 4's spec.

- [ ] **Step 1: Write the failing test**

```js
const NEWS_READY = 'form[data-vb-newsletter-form-init]';
const NEWSLETTER = (attrs = '') => `<form action="/subscribe" method="post" data-vb-newsletter-form data-vb-newsletter-lists="release-notes" ${attrs}>
  <form-field><label for="e">Email</label><input id="e" name="email" type="email" required><output class="error"></output></form-field>
  <output data-vb-newsletter-status aria-live="polite"></output>
  <button type="submit" id="go">Subscribe</button>
</form>`;

test.describe('V8: with data-validate, nothing is sent until the form is valid', () => {
  test('email form: an invalid form sends nothing, a valid one sends once', async ({ page }) => {
    const sent = recordRequests(page);
    await accept(page);
    await loadForm(page, CONTACT('data-validate'), `${EMAIL_READY}[data-vb-enhanced]`);
    await page.click('#go');
    await expect(page.locator('#n')).toHaveAttribute('aria-invalid', 'true');
    await page.waitForTimeout(200);
    expect(sent).toEqual([]);
    await fillContact(page);
    await page.click('#go');
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.map((r) => r.path)).toEqual(['/go/contact']);
  });

  test('newsletter form: an invalid form sends nothing, a valid one sends once', async ({ page }) => {
    const sent = recordRequests(page);
    await page.route('**/go/**', (route) => route.fulfill({
      status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["release-notes"]}',
    }));
    await loadForm(page, NEWSLETTER('data-validate'), `${NEWS_READY}[data-vb-enhanced] form-field[data-upgraded]`);
    await page.fill('#e', 'not-an-address');
    await page.click('#go');
    await expect(page.locator('#e')).toHaveAttribute('aria-invalid', 'true');
    await page.waitForTimeout(200);
    expect(sent).toEqual([]);
    await page.fill('#e', 'ada@example.com');
    await page.click('#go');
    await expect(page.locator('[data-vb-newsletter-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.map((r) => ({ path: r.path, body: JSON.parse(r.body) }))).toEqual([
      { path: '/go/newsletter/subscribe', body: { email: 'ada@example.com', lists: ['release-notes'] } },
    ]);
  });

  test('newsletter form without data-validate still sends once', async ({ page }) => {
    const sent = recordRequests(page);
    await page.route('**/go/**', (route) => route.fulfill({
      status: 201, contentType: 'application/json', body: '{"status":"subscribed","lists":["release-notes"]}',
    }));
    await loadForm(page, NEWSLETTER(), NEWS_READY);
    await page.fill('#e', 'ada@example.com');
    await page.click('#go');
    await expect(page.locator('[data-vb-newsletter-status]')).toHaveAttribute('data-state', 'success');
    expect(sent.length).toBe(1);
  });
});
```

Run: `npx playwright test tests/components/email-newsletter-forms.spec.js --project=desktop -g V8`
Expected: the two `data-validate` tests FAIL: a request is sent for the invalid form, and two for the valid one

- [ ] **Step 2: Hand the submission over through the coordinator's event mode**

In `enhance(form)` of both utilities: when `isCoordinated(form)`, set `form.dataset.submit = 'event'`. Register two listeners with the existing handler: on `submit`, which returns without doing anything when the form has `data-vb-enhanced` (the coordinator owns that event); and on `vb:submit`, which always sends. A form the coordinator has not enhanced behaves as today. The file header of each says so in one sentence.

- [ ] **Step 3: Run the spec and see it pass**

Run: `npx playwright test tests/components/email-newsletter-forms.spec.js --project=desktop`
Expected: PASS, 5 tests

- [ ] **Step 4: Document and commit**

`data-vb-email-form.html` and `data-vb-newsletter-form.html` each gain one sentence in their overview: "With `data-validate` on the same form, the form coordinator validates first and nothing is sent until the form is valid."

```bash
git add src/utils/email-form-init.js src/utils/newsletter-form-init.js tests/components/email-newsletter-forms.spec.js site/src/pages/docs/attributes/data-vb-email-form.html site/src/pages/docs/attributes/data-vb-newsletter-form.html
git commit -m "fix(forms): email and newsletter forms wait for validation"
```

### Task 17: A draft survives a failed submission (V12)

**Files:**
- Modify: `src/utils/autosave-init.js:1-8,228-242`, `site/src/pages/docs/attributes/data-autosave.html:4,16,69`
- Create: `tests/components/autosave-submit.spec.js`

- [ ] **Step 1: Write the failing test**

```js
/**
 * data-autosave: when a submission deletes the draft, and when it must not.
 * Tests the working tree: /src is served from disk, not the build.
 */
import { test, expect } from 'playwright/test';
import { loadForm } from '../support/form-page.js';

const KEY = 'vb:autosave:draft-test';
const READY = 'form[data-autosave-init]';
const draft = (page) => page.evaluate((key) => localStorage.getItem(key), KEY);

const FORM = (attrs, extra = '') => `<form data-autosave="draft-test" ${attrs}>
  <label for="note">Note</label><textarea id="note" name="note"></textarea>${extra}
  <button type="submit" id="go">Send</button>
</form>`;
const FETCH = (action) => `data-validate data-submit="fetch" action="${action}" method="post"`;

async function typeNote(page, text = 'Something worth keeping') {
  await page.fill('#note', text);
  await expect.poll(() => draft(page)).toContain(text);
}

test.describe('the draft is kept when the submission did not work', () => {
  test('a 500 keeps the draft, and a later visit restores it', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/error')), READY);
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-error', 'network');
    expect(await draft(page)).toContain('Something worth keeping');
    await page.reload();
    await expect(page.locator('#note')).toHaveValue('Something worth keeping');
  });

  test('a submission stopped by validation keeps the draft', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/ok'), '<label for="title">Title</label><input id="title" name="title" required>'), READY);
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('#title')).toHaveAttribute('aria-invalid', 'true');
    expect(await draft(page)).toContain('Something worth keeping');
  });

  test('a request that is never answered keeps the draft', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/hang')), READY);
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-submitting', '');
    await page.waitForTimeout(300);
    expect(await draft(page)).toContain('Something worth keeping');
  });

  test('a declined confirmation keeps the draft', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/ok')), READY);
    await page.evaluate(() => document.querySelector('form').addEventListener('vb:beforesubmit', (e) => e.preventDefault()));
    await typeNote(page);
    await page.click('#go');
    await page.waitForTimeout(200);
    expect(await draft(page)).toContain('Something worth keeping');
  });
});

test.describe('the draft is deleted when the submission worked', () => {
  test('a fetch success deletes it, and later typing starts a new one', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/ok')), READY);
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('form')).toHaveAttribute('data-success', '');
    await expect.poll(() => draft(page)).toBeNull();
    await typeNote(page, 'A second note');
  });

  test('a redirect deletes it', async ({ page }) => {
    await loadForm(page, FORM(FETCH('/__form/redirect')), READY);
    await typeNote(page);
    await Promise.all([page.waitForURL('**/__form/landed'), page.click('#go')]);
    expect(await draft(page)).toBeNull();
  });

  test('a native submission deletes it', async ({ page }) => {
    await loadForm(page, FORM('action="/__form/landed" method="get"'), READY);
    await typeNote(page);
    await Promise.all([page.waitForURL('**/__form/landed?**'), page.click('#go')]);
    expect(await draft(page)).toBeNull();
  });

  test('an email form that keeps its fields after sending deletes it', async ({ page }) => {
    await page.route('**/go/**', (route) => route.fulfill({
      status: 202, contentType: 'application/json', body: '{"status":"queued","id":"msg_test"}',
    }));
    await loadForm(page, `<form data-autosave="draft-test" data-vb-email-form data-vb-email-no-reset action="/contact" method="post">
      <label for="note">Message</label><textarea id="note" name="message"></textarea>
      <output data-vb-email-status></output><button type="submit" id="go">Send</button></form>`,
    'form[data-autosave-init][data-vb-email-form-init]');
    await typeNote(page);
    await page.click('#go');
    await expect(page.locator('[data-vb-email-status]')).toHaveAttribute('data-state', 'success');
    await expect.poll(() => draft(page)).toBeNull();
  });
});
```

Run: `npx playwright test tests/components/autosave-submit.spec.js --project=desktop`
Expected: the four tests in the first group FAIL (the draft is `null`); the second group passes.

- [ ] **Step 2: Delete the draft on an accepted submission, not on the submit event**

Replace the `submit` listener in `autosave-init.js` with three signals, each calling `clear()`:

1. `submit`: after the event has finished dispatching (`setTimeout(…, 0)`, the pattern the `reset` listener already uses), and only when it was not `defaultPrevented`. This is a native submission leaving the page.
2. The form gains `data-success`: a `MutationObserver` on the form with `attributeFilter: ['data-success']`. This covers fetch mode, a redirect (task 14) and any other code that marks the form.
3. `vb-email-form:success` or `vb-newsletter-form:success` on the form.

A pending debounced save is no longer cancelled on submit: the draft stays current until one of the signals arrives. The `reset` listener is unchanged. Rewrite the file header's "Clears on submit and reset" to match.

- [ ] **Step 3: Run the autosave specs and see them pass**

Run: `npx playwright test tests/components/autosave-submit.spec.js tests/components/autosave.spec.js --project=desktop`
Expected: PASS. (`autosave.spec.js` uses built demo pages; run `npm run build:demos && npm run build:site-assets` first if it reports stale behaviour.)

- [ ] **Step 4: Document and commit**

`data-autosave.html`: the description (line 4) and the overview (line 16) say the draft is deleted when a submission is accepted or the form is reset. Line 69 becomes: "A draft is deleted when the submission is accepted: a native submission that goes ahead, a `data-submit="fetch"` success or redirect, or a sent email or newsletter form. A submission that validation stops, that fails or that is never answered keeps the draft. If your own script sends the form, call `form.reset()` or set `data-success` on the form when it has worked."

```bash
git add src/utils/autosave-init.js tests/components/autosave-submit.spec.js site/src/pages/docs/attributes/data-autosave.html
git commit -m "fix(autosave): keep the draft until the submission is accepted"
```

### Task 18: The mask stops changing digits (V7)

**Files:**
- Modify: `src/utils/mask-init.js:1-23,32-38,188-272`, `site/src/pages/docs/attributes/data-mask.html:52-69`
- Test: `tests/components/form-attrs-g1.spec.js` (add to the `data-mask` describe)

- [ ] **Step 1: Write the failing test**

```js
  const check = (/** @type {HTMLInputElement} */ el) => el.checkValidity();

  test('a value with more digits than the mask holds is left as it is and invalid', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone" placeholder="(555) 123-4567">`);
    const p = page.locator('#p');
    await p.evaluate((/** @type {HTMLInputElement} */ el) => {
      el.value = '+1 555 123 4567';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(await p.inputValue()).toBe('+1 555 123 4567');
    expect(await p.getAttribute('data-raw-value')).toBe('15551234567');
    expect(await p.evaluate(check)).toBe(false);
    expect(await p.evaluate((/** @type {HTMLInputElement} */ el) => el.validationMessage)).toContain('(555) 123-4567');
  });

  test('typing an eleventh digit keeps every digit, and correcting it formats again (Review Focus 5)', async ({ page }) => {
    await load(page, `<label for="p">Phone</label><input type="tel" id="p" data-mask="phone">`);
    const p = page.locator('#p');
    expect(await p.getAttribute('maxlength')).toBeNull();
    await p.pressSequentially('15551234567');
    expect((await p.inputValue()).replace(/\D/g, '')).toBe('15551234567');
    expect(await p.evaluate(check)).toBe(false);
    await p.evaluate((/** @type {HTMLInputElement} */ el) => el.setSelectionRange(2, 2));
    await page.keyboard.press('Backspace');
    expect(await p.inputValue()).toBe('(555) 123-4567');
    expect(await p.getAttribute('data-raw-value')).toBe('5551234567');
    expect(await p.evaluate(check)).toBe(true);
  });

  test('credit-card takes 15, 16 and 19 digits without changing them', async ({ page }) => {
    for (const [digits, shown] of [
      ['378282246310005', '3782 8224 6310 005'],
      ['4111111111111111', '4111 1111 1111 1111'],
      ['6212345678901234567', '6212 3456 7890 1234 567'],
    ]) {
      await load(page, `<label for="c">Card</label><input type="text" id="c" data-mask="credit-card">`);
      const c = page.locator('#c');
      await c.pressSequentially(digits);
      expect(await c.inputValue()).toBe(shown);
      expect(await c.evaluate(check)).toBe(true);
    }
  });

  test('a 14-digit card number is incomplete', async ({ page }) => {
    await load(page, `<label for="c">Card</label><input type="text" id="c" data-mask="credit-card">`);
    await page.locator('#c').pressSequentially('41111111111111');
    expect(await page.locator('#c').evaluate(check)).toBe(false);
  });

  test('an authored maxlength is kept', async ({ page }) => {
    await load(page, `<label for="z">Zip</label><input type="text" id="z" data-mask="zip" maxlength="5">`);
    expect(await page.locator('#z').getAttribute('maxlength')).toBe('5');
  });
```

Run: `npx playwright test tests/components/form-attrs-g1.spec.js --project=desktop -g data-mask`
Expected: the first three FAIL: `(155) 512-3456`, a `maxlength` of 14, a 15-digit number reported incomplete. The last two pass already and guard the change.

- [ ] **Step 2: Change the mask**

- The automatic `maxlength` goes. An authored one is the author's choice.
- `'credit-card'` becomes `{ pattern: '#### #### #### #### ###', accept: /\d/, min: 15 }`. A value is incomplete when it has fewer characters than `min`, or than the number of slots when a preset has no `min`.
- In `formatAll` and `handleFormat`, when the extracted characters outnumber the slots: `input.value` is not written, `data-raw-value` holds every extracted character, the input is marked invalid, and the caret is left alone. `before` and `inputType` are still reset.
- The message for a value that is too long comes from `data-mask-message` when authored; otherwise `Enter a value like <placeholder>.`, or `Enter a value in the expected format.` when there is no placeholder. The message for an incomplete value is unchanged.
- The file header no longer says `maxlength` is set, and describes the two invalid cases.

- [ ] **Step 3: Run the mask tests and see them pass**

Run: `npx playwright test tests/components/form-attrs-g1.spec.js --project=desktop`
Expected: PASS, including the nine existing mask tests

- [ ] **Step 4: Document and commit**

`data-mask.html`: the `data-mask-message` row covers a value that is "started but not complete, or longer than the mask allows"; the `inputmode`, `maxlength` row becomes `inputmode` only; the presets text says the card preset takes 15 to 19 digits; add one sentence: "A value with more characters than the mask holds, such as a telephone number pasted with its country code, is left exactly as entered and marked invalid. Nothing is removed or moved."

```bash
git add src/utils/mask-init.js tests/components/form-attrs-g1.spec.js site/src/pages/docs/attributes/data-mask.html
git commit -m "fix(mask): never drop or shift what was entered"
```

### Task 19: Ship Part B

- [ ] **Step 1: Add the changelog entries**

Under `## [Unreleased]` in `CHANGELOG.md`:

`### Fixed`
- "**`data-submit="fetch"` no longer sends a form twice.** Further submits are ignored while a request is pending."
- "**A server error is always shown.** A message for a control outside `<form-field>`, or for the form as a whole, used to disappear; it now appears in the summary or in `[data-form-error]`."
- "**A redirect after a fetch submission takes the user to that page.** The response used to be discarded and the success message shown."
- "**A fetch success with no `[data-form-success]` no longer blanks the form.** A status message is added and the form stays; `data-message-success` sets its text."
- "**`data-submit` works without `data-validate`**, with the browser's own validation messages."
- "**Email and newsletter forms with `data-validate` wait for validation.** They sent an invalid form once and a valid form twice."
- "**Draft autosave keeps the draft when a submission fails**, is stopped by validation or is never answered."
- "**`data-mask` never drops or shifts what was entered.** A value that does not fit is left as it is and marked invalid, and the card preset takes 15 to 19 digits."

`### Changed`
- "**`data-submit="fetch"` refuses a method or encoding it cannot send (breaking).** `method="put"` used to go out as POST and `enctype="application/json"` as urlencoded; now nothing is sent and the form-level error is shown."
- "**`data-mask` no longer sets `maxlength` (breaking).**"

- [ ] **Step 2: Build and run every CI gate**

The commands and expectations of task 9, step 1. Then the visual suites, because a stylesheet changed:

```bash
npm run test:visual
npm run test:elements
```

Expected: no differences. A difference in a form's success or error state is expected to be absent from the baselines; investigate any other.

- [ ] **Step 3: Commit, push and watch CI**

Task 9, steps 2 and 3, with the changelog in the first commit:

```bash
git add CHANGELOG.md && git commit -m "docs(changelog): Form Next step 2 fixes"
```

- [ ] **Step 4: Close the issues and note the plan**

```bash
bd close xbxgf u2350 i07ae --reason="Form Next step 2: docs/plans/2026-12-04-001-fix-form-next-steps-1-2-plan.md"
bd update to4b9 --notes="Steps 1 and 2 shipped. Step 3 (contract and request code) is next; the mask rework is step 5."
git add .beads/issues.jsonl && git commit -m "chore(beads): close Form Next step 2 issues" && git push -q origin work/next work/next:main
```

---

### Changes made in the Part B review

An independent review of tasks 10 to 18 found one critical problem and nine important ones. All were fixed in one pass, each with a test that was seen to fail first. Where they differ from the task text above, the code and its tests are right and the task text is the record of the first intent.

- **A redirect is acceptance only if it led to a page that loaded** (task 14, and the call in the table above). The first version tested only `response.redirected`. A 307 or 308 to an endpoint that answered 422, or a 303 to a 500, then navigated away and deleted the saved draft. Now the page is followed only when the final response is a 2xx HTML page. Any other redirected response is handled like one that was not redirected. A redirect back to the form's own page reloads it without marking the form accepted, so the draft survives. If the browser never leaves, the form is given back after ten seconds.
- **A server message describes one attempt** (task 12). It is cleared when its field is edited, on the next submit and on reset. A reset leaves a success message in place. A message on a field the user did not edit used to block the next attempt with nothing shown, and one keyed to a button's name blocked the form for good. A button is never marked.
- **Custom elements** (task 12): a control is matched by its `name` attribute as well as the property, and one with no `setCustomValidity()` gets its message in the form-level region with its label. Before, the call threw and every message was replaced by the generic one.
- **The form-level region** (task 12): each message is an element, a flagged control points at its line with `aria-describedby`, the line goes when the control is corrected, and the region takes focus when it carries the messages. `white-space: pre-line` is gone, so authored text is no longer reflowed.
- **`data-submit` alone** (task 15): a check only the coordinator makes, such as `data-match`, is now reported by the browser. The request plan is checked before `vb:beforesubmit`, so a loading button never starts for a refused method.
- **The mask** (task 18): a whole value (pasted over the field, autofilled, scripted or authored) is formatted only if nothing in it is lost or regrouped. `ABC-1234` in `AA-####`, `+45 12 34 56 78` in the phone mask and `1/5/2026` in the date mask used to be changed and reported valid. They are now left as entered and invalid. The card preset reads its digits in any grouping, so a number pasted as an American Express card prints it (4-6-5) is still accepted. Typing is unchanged.
- **Autosave** (task 17): the behaviour is unchanged, but the pages that still described the old one are corrected, the change is marked breaking in the changelog, and the older test that pinned "a cancelled submit deletes the draft" is rewritten.
- **The utilities** (task 16) warn in the console when they replace an authored `data-submit`, and the documentation says they are the one sender.
- **Smaller things:** a control named `action` no longer changes where the form is sent; the two explicit smooth scrolls respect reduced motion; a list of messages is joined and a value that is not a message is ignored; the phone demo uses `autocomplete="tel-national"` on `type="text"` with `inputmode="tel"` (the first version kept `type="tel"`, which `lint:html` rightly refused: HTML allows `tel-national` only on a text field).
- **Tests** now cover each of these, a too-long authored mask value, every redirect status, a second attempt after a server error, the utilities' own in-flight guards and the autosave cases the review measured. Each was checked by taking the fix back and seeing the test fail.

Left for step 3, as the design document says: a request time limit, RFC 9457 errors in the coordinator, a 2xx page that is the form re-rendered with errors, and trying `content` before `redirect` (see the amendment in section 5.5 of the design document).
