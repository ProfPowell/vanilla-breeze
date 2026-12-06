/**
 * Form outcome routes for the Playwright suite, under /__form/.
 *
 * The suite's server serves files and ignores the method, so a form test
 * could not see a redirect, an error status or a server that never answers
 * without faking fetch in the page. These routes give those answers for
 * real. Each one answers any method.
 *
 *   /__form/ok           200, "ok"
 *   /__form/slow?ms=N    200, "ok", after N milliseconds (default 400)
 *   /__form/redirect     303 to /__form/landed; ?to=NAME goes to
 *                        /__form/NAME, ?to=/path to that path on this
 *                        server, and ?status=307 (301, 302, 308) changes
 *                        the kind of redirect
 *   /__form/landed       200, a small page with <h1 id="landed">
 *   /__form/back?key=K   200, a page whose form (autosave key K) posts to
 *                        a redirect that leads back to this same page;
 *                        with &id= the form has no id
 *   /__form/invalid      422, JSON { errors: { name: message } }
 *   /__form/error        500
 *   /__form/hang         never answers
 *   /__form/stall        200 and the first bytes of a page, then nothing
 *
 * /__form/answer and /__form/contract/* are in test-server-contract.mjs:
 * an answer made to order, and an endpoint that follows the form
 * submission contract.
 */

import { handleContractRoute } from './test-server-contract.mjs';

/** One message for a field in <form-field>, a bare field, a radio group, a hidden field and no field. */
const INVALID = {
  errors: {
    email: 'That address is already registered.',
    code: 'That code has expired.',
    plan: 'Choose a plan.',
    token: 'Your session has expired.',
    _form: 'We could not save your details.',
  },
};

const LANDED = '<!doctype html><title>Landed</title><h1 id="landed">Landed</h1>';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/**
 * Where a redirect goes: another form route by name, or a path on this
 * server. Never another site, whatever the query says.
 * @param {string | null} to
 */
function redirectTarget(to) {
  if (to && /^\/(?![/\\])/.test(to)) return to;
  if (to && /^[a-z]+$/.test(to)) return `/__form/${to}`;
  return '/__form/landed';
}

/**
 * A page with a form that posts to a redirect leading back to the page
 * itself: what a server does when it answers a post by redirecting back.
 * @param {string} key - The form's autosave key
 * @param {string} self - This page's own path and query
 * @param {boolean} [withId] - Give the form an id (a form with one is
 *   re-rendered in place; one without makes the page load again)
 */
function backPage(key, self, withId = true) {
  const safeKey = key.replace(/[^\w-]/g, '');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Back</title>
<link rel="stylesheet" href="/src/main.css">
<script type="module" src="/src/main.js"></script>
</head><body><main>
<form ${withId ? 'id="f" ' : ''}data-validate data-submit="fetch" data-autosave="${safeKey}" action="/__form/redirect?to=${encodeURIComponent(self)}" method="post">
  <label for="note">Note</label><textarea id="note" name="note"></textarea>
  <button type="submit" id="go">Send</button>
</form>
</main></body></html>`;
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {string} type
 * @param {string} body
 * @param {Record<string, string>} [headers]
 */
function send(res, status, type, body, headers = {}) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers });
  res.end(body);
}

/**
 * Answer a request to /__form/*.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @returns {boolean} true when the path is one of these routes: it was
 *   answered, or for /__form/hang deliberately left open
 */
export function handleFormRoute(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (!url.pathname.startsWith('/__form/')) return false;

  // The contract routes read the body, so they come before it is let go.
  if (handleContractRoute(req, res, url)) return true;

  // The body is not used. Reading it to the end keeps the connection usable.
  req.resume();

  switch (url.pathname) {
    case '/__form/ok':
      send(res, 200, 'text/plain', 'ok');
      break;
    case '/__form/slow': {
      const ms = Number(url.searchParams.get('ms') ?? 400);
      setTimeout(() => send(res, 200, 'text/plain', 'ok'), Number.isFinite(ms) ? ms : 400);
      break;
    }
    case '/__form/redirect': {
      const status = Number(url.searchParams.get('status'));
      send(res, REDIRECTS.has(status) ? status : 303, 'text/plain', '', {
        location: redirectTarget(url.searchParams.get('to')),
      });
      break;
    }
    case '/__form/back': {
      const key = url.searchParams.get('key') ?? 'back';
      // ?id= (an empty id) leaves the form without one.
      const withId = url.searchParams.get('id') !== '';
      const self = `/__form/back?key=${key.replace(/[^\w-]/g, '')}${withId ? '' : '&id='}`;
      send(res, 200, 'text/html; charset=utf-8', backPage(key, self, withId));
      break;
    }
    case '/__form/landed':
      send(res, 200, 'text/html; charset=utf-8', LANDED);
      break;
    case '/__form/invalid':
      send(res, 422, 'application/json', JSON.stringify(INVALID));
      break;
    case '/__form/error':
      send(res, 500, 'text/plain', 'Server error');
      break;
    case '/__form/hang':
      // Never answered: the client gives up, or the test ends.
      break;
    case '/__form/stall':
      // The answer begins and never ends: its headers, a few bytes of
      // body, then nothing. A client waiting for the body waits for ever.
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.write('<!doctype html>');
      break;
    default:
      send(res, 404, 'text/plain', `No form route ${url.pathname}`);
  }
  return true;
}
