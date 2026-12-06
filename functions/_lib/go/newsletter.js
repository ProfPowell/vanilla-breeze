/**
 * /go/newsletter/* — list-based subscription management.
 *
 * Storage layout (in env.VB_KV):
 *   newsletter:{email}    JSON array of list ids the email is subscribed to
 *
 * Available lists are configured via env.NEWSLETTER_LISTS (comma-separated).
 * Default: weekly-digest, release-notes, security-alerts.
 *
 * The two POST routes answer a form, whichever way it was sent (the form
 * submission contract, admin/specs/form-submission-v1.md, section 11): a
 * form with no script is redirected to env.NEWSLETTER_DONE_URL, or shown a
 * small page; a script gets the JSON it always got; what is wrong with the
 * fields is said as RFC 9457 problem details. A request from another site
 * is refused unless its origin is listed in env.GO_ALLOWED_ORIGINS, and no
 * answer here is for every origin: who is subscribed to what is not for
 * any page on the web to change or to read.
 */

import { json, err } from './shared.js';
import { guard } from './guard.js';
import { readForm, acceptsHtml, seeOther, invalid, refuse, page, donePath, sameOriginReferer } from './form.js';
import { isAddress } from './email.js';

/** The largest request the POST routes read, in bytes. */
const BODY_LIMIT = 32768;

/** The longest key Workers KV takes, in bytes. A longer one makes it throw. */
const KEY_LIMIT = 512;

/** What any method but POST is told. */
const NOT_A_POST = 'This address takes a POST.';

function getAvailableLists(env) {
  const raw = env.NEWSLETTER_LISTS || 'weekly-digest,release-notes,security-alerts';
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

function key(email) {
  return `newsletter:${email.toLowerCase()}`;
}

/**
 * Can this address be a key of the storage? An address may be 254
 * characters, and outside ASCII a character is up to four bytes.
 * @param {string} email
 */
function fitsStorage(email) {
  return new TextEncoder().encode(key(email)).length <= KEY_LIMIT;
}

async function readSubs(env, email) {
  const list = await env.VB_KV.get(key(email), 'json');
  return new Set(Array.isArray(list) ? list : []);
}

async function writeSubs(env, email, set) {
  if (set.size === 0) {
    await env.VB_KV.delete(key(email));
  } else {
    await env.VB_KV.put(key(email), JSON.stringify([...set]));
  }
}

/**
 * The storage, or null when this site has none. The operator is told why
 * in the log; a visitor is told only that the newsletter is not set up.
 * @param {any} env
 */
function storage(env) {
  if (env?.VB_KV) return env.VB_KV;
  console.error('[newsletter] VB_KV is not bound, so /go/newsletter is closed. See admin/reference-implementations/cloudflare/README.md for setup.');
  return null;
}

/**
 * The email and the lists of a subscription form. A form sends one list as
 * text and several as a list (`lists=a&lists=b`, `lists[]=a`); a script
 * sends a list. Anything that is not text counts as missing.
 *
 * @param {Record<string, unknown>} data - From readForm()
 * @param {string[] | null} offered - The lists that can be chosen; null when any id will do
 * @returns {{ email: string, lists: string[], errors?: undefined } | { errors: { detail: string, pointer: string }[] }}
 */
function readSubscription(data, offered) {
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  const named = Array.isArray(data.lists) ? data.lists : [data.lists];
  const asked = [...new Set(named.filter((id) => typeof id === 'string' && id.trim() !== '').map((id) => id.trim()))];
  const lists = offered ? asked.filter((id) => offered.includes(id)) : asked;

  /** @type {{ detail: string, pointer: string }[]} */
  const errors = [];
  if (!isAddress(email)) errors.push({ detail: 'Enter an email address like name@example.com.', pointer: '#/email' });
  else if (!fitsStorage(email)) errors.push({ detail: 'That address is too long.', pointer: '#/email' });
  if (lists.length === 0) errors.push({ detail: 'Choose at least one list.', pointer: '#/lists' });
  return errors.length ? { errors } : { email, lists };
}

/**
 * The shared course of the two POST routes: the cross-site check, closed
 * without storage, the body, the fields, then the change itself.
 *
 * @param {Request} request
 * @param {any} env
 * @param {object} route
 * @param {boolean} route.offeredOnly - Only lists this site offers can be named
 * @param {string} route.refusal - What an invalid form is told for the form as a whole
 * @param {string} route.title - The title of the page a form with no script is shown
 * @param {string} route.message - That page's one sentence
 * @param {(email: string, lists: string[]) => Promise<{ status: number, body: unknown }>} route.change
 * @returns {Promise<Response>}
 */
async function answerForm(request, env, { offeredOnly, refusal, title, message, change }) {
  const access = guard(request, env);
  if (!access.allowed) return refuse(request, 403, 'Requests from another site are not accepted.');
  const { cors } = access;

  if (!storage(env)) return refuse(request, 503, 'The newsletter is not set up on this site.', cors);

  const form = await readForm(request, { limit: BODY_LIMIT });
  if (!form.ok) return refuse(request, form.status, form.detail, cors);
  // A POST and nothing else. The cross-site check lets a safe method pass,
  // and readForm() reads a GET's fields from its address: a handler wired
  // to every method would otherwise change a subscription for an image
  // tag. A POST that asks to be read as a PUT or a DELETE (`_method`) is
  // neither of these two routes.
  if (form.method !== 'POST') return refuse(request, 405, NOT_A_POST, { ...cors, Allow: 'POST' });

  const read = readSubscription(form.data, offeredOnly ? getAvailableLists(env) : null);
  if (read.errors) return invalid(request, { detail: refusal, errors: read.errors }, { headers: cors });

  const done = await change(read.email, read.lists);
  if (!acceptsHtml(request)) return json(done.body, done.status, cors, { cors: false });

  const to = donePath(env?.NEWSLETTER_DONE_URL, 'NEWSLETTER_DONE_URL');
  if (to) return seeOther(request, to, cors);
  return page(200, { title, messages: [message], onward: sameOriginReferer(request) }, cors);
}

// ── POST /go/newsletter/subscribe ──────────────────────────────────

/**
 * @param {Request} request
 * @param {any} env
 * @returns {Promise<Response>} 201 `{ status: 'subscribed', lists }` for a
 *   script, a redirect or a page for a client that accepts HTML, or a problem
 */
export function subscribe(request, env) {
  return answerForm(request, env, {
    offeredOnly: true,
    refusal: 'You were not subscribed.',
    title: 'You are subscribed',
    message: 'Thank you. You will hear from us.',
    change: async (email, lists) => {
      const set = await readSubs(env, email);
      for (const list of lists) set.add(list);
      await writeSubs(env, email, set);
      return { status: 201, body: { status: 'subscribed', lists: [...set] } };
    },
  });
}

// ── POST /go/newsletter/unsubscribe ────────────────────────────────

/**
 * @param {Request} request
 * @param {any} env
 * @returns {Promise<Response>} 200 `{ status: 'unsubscribed', lists }` for a
 *   script, a redirect or a page for a client that accepts HTML, or a problem
 */
export function unsubscribe(request, env) {
  return answerForm(request, env, {
    // A list that is no longer offered can still be left.
    offeredOnly: false,
    refusal: 'Nothing was changed.',
    title: 'You are unsubscribed',
    message: 'You will not hear from us on those lists again.',
    change: async (email, lists) => {
      const set = await readSubs(env, email);
      for (const list of lists) set.delete(list);
      await writeSubs(env, email, set);
      return { status: 200, body: { status: 'unsubscribed', lists } };
    },
  });
}

// ── GET /go/newsletter/preferences?email=… ─────────────────────────

/**
 * @param {Request} request
 * @param {any} env
 * @returns {Promise<Response>} `{ subscriptions, available }`, readable by
 *   this origin and by an origin on the configured list
 */
export async function preferences(request, env) {
  const { cors } = /** @type {{ cors: Record<string, string> }} */ (guard(request, env));
  const options = { cors: false, headers: cors };
  if (!storage(env)) return err(503, 'service_unavailable', 'The newsletter is not set up on this site.', options);

  const url = new URL(request.url);
  const email = url.searchParams.get('email');
  if (!email) return err(400, 'invalid_input', 'email query param required', options);
  // An address the storage cannot hold has no subscriptions. The page asks
  // while the address is still being typed, so this is an answer, not an error.
  const set = fitsStorage(email) ? await readSubs(env, email) : new Set();
  return json({ subscriptions: [...set], available: getAvailableLists(env) }, 200, cors, { cors: false });
}
