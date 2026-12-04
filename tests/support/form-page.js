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
 * Load a page whose <main> holds `body`, with Vanilla Breeze from /src.
 *
 * @param {import('playwright/test').Page} page
 * @param {string} body - Markup placed inside <main>
 * @param {string} [ready] - Selector that means the enhancement under test has run
 */
export async function loadForm(page, body, ready = 'form[data-vb-enhanced]') {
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
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector(ready, { state: 'attached', timeout: 5000 });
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
