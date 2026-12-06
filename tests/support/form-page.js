/**
 * Shared helpers for form behaviour specs.
 *
 * loadForm() serves a fixture page from an intercepted URL on the test
 * server's origin, with /src read from the working tree (not the build),
 * so a spec tests the code as it is on disk. Requests the page then makes
 * to /__form/* are answered for real by scripts/test-server.mjs, which is
 * what makes a redirect, an error status and a server that never answers
 * testable.
 */
import { join } from 'node:path';

const REPO = join(import.meta.dirname, '..', '..');

/**
 * Serve /src/** from the working tree, for any page this test opens. The
 * test server's own /src is a built copy.
 *
 * @param {import('playwright/test').Page} page
 */
export async function serveSource(page) {
  await page.route('**/src/**', (route) => route.fulfill({
    path: join(REPO, decodeURIComponent(new URL(route.request().url()).pathname)),
  }));
}

/**
 * Serve a fixture page whose <main> holds `body`, with Vanilla Breeze from
 * /src, at an address of its own on the test server's origin.
 *
 * @param {import('playwright/test').Page} page
 * @param {string} body - Markup placed inside <main>
 * @returns {Promise<string>} The page's address
 */
async function serveFixture(page, body) {
  await serveSource(page);
  const url = `/__form-page-${Math.random().toString(36).slice(2)}.html`;
  await page.route(`**${url}`, (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><html lang="en"><head><meta charset="utf-8">
      <link rel="stylesheet" href="/src/main.css">
      <script type="module" src="/src/main.js"></script>
      </head><body><main>${body}</main></body></html>`,
  }));
  return url;
}

/**
 * Load a page whose <main> holds `body`, with Vanilla Breeze from /src.
 *
 * @param {import('playwright/test').Page} page
 * @param {string} body - Markup placed inside <main>
 * @param {string} [ready] - Selector that means the enhancement under test has run
 */
export async function loadForm(page, body, ready = 'form[data-vb-enhanced]') {
  const url = await serveFixture(page, body);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector(ready, { state: 'attached', timeout: 5000 });
}

/**
 * Load the same page in a browser with scripting turned off: what the form
 * does when the browser alone sends it. The caller closes the context.
 *
 * @param {import('playwright/test').Browser} browser
 * @param {string} body - Markup placed inside <main>
 * @returns {Promise<{ page: import('playwright/test').Page, context: import('playwright/test').BrowserContext }>}
 */
export async function loadFormNoScript(browser, body) {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(await serveFixture(page, body), { waitUntil: 'load' });
  return { page, context };
}

/**
 * What the contract endpoint received for a case
 * (/__form/contract/echo?case=ID, or /invalid), or null when nothing has
 * arrived yet: `method` is the one the server acts on (after `_method`),
 * `sent` the one that was on the wire.
 *
 * @param {import('playwright/test').Page} page
 * @param {string} id
 * @returns {Promise<{ method: string, sent: string, encoding: string, data: Record<string, any>, headers: Record<string, string> } | null>}
 */
export async function received(page, id) {
  const response = await page.request.get(`/__form/contract/received?case=${encodeURIComponent(id)}`);
  return response.ok() ? response.json() : null;
}

/**
 * A value as a urlencoded post can say it, for comparing what a server
 * understood from JSON with what it understood from a native post: numbers
 * and booleans become text, and a key whose value is false, null or an
 * empty list is dropped, because a native post has no entry for it.
 *
 * @param {any} value
 * @returns {any}
 */
export function comparable(value) {
  if (Array.isArray(value)) return value.map(comparable);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([, item]) => item !== false && item !== null && !(Array.isArray(item) && item.length === 0))
      .map(([key, item]) => [key, comparable(item)]));
  }
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : value;
}

/**
 * The address of the test server's made-to-order answer:
 * answer({ status: '429', 'h.retry-after': '2' }).
 *
 * @param {Record<string, string>} parts - status, type, body, and h.NAME for a header
 * @returns {string}
 */
export function answer(parts) {
  return `/__form/answer?${new URLSearchParams(parts)}`;
}

/**
 * The smallest fetch-mode form: one text field `t` with the value "T" and
 * a submit button `#go`.
 *
 * @param {string} action
 * @param {string} [attrs] - More attributes for the form
 * @returns {string}
 */
export function simpleForm(action, attrs = '') {
  return `<form id="f" action="${action}" method="post" data-submit="fetch" ${attrs}><label for="t">Title</label><input id="t" name="t" value="T"><button id="go">Send</button></form>`;
}

/**
 * Every request the page sends to /__form/* or /go/*, in order. The array
 * is live: it grows as requests are made.
 *
 * @param {import('playwright/test').Page} page
 * @returns {{ method: string, path: string, search: string, body: string | null }[]}
 */
export function recordRequests(page) {
  /** @type {{ method: string, path: string, search: string, body: string | null }[]} */
  const sent = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith('/__form/') && !url.pathname.startsWith('/go/')) return;
    sent.push({ method: request.method(), path: url.pathname, search: url.search, body: request.postData() });
  });
  return sent;
}
