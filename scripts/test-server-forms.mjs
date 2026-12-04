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
 *   /__form/redirect     303 to /__form/landed
 *   /__form/landed       200, a small page with <h1 id="landed">
 *   /__form/invalid      422, JSON { errors: { name: message } }
 *   /__form/error        500
 *   /__form/hang         never answers
 */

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
    case '/__form/redirect':
      send(res, 303, 'text/plain', '', { location: '/__form/landed' });
      break;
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
    default:
      send(res, 404, 'text/plain', `No form route ${url.pathname}`);
  }
  return true;
}
