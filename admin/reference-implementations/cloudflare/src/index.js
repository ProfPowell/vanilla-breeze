/**
 * VB /go/* — Cloudflare Worker entry point.
 *
 * One Worker handles every reserved /go/ endpoint. Storage goes through
 * a single KV binding (env.VB_KV); email through env.RESEND_API_KEY +
 * env.RESEND_FROM if configured (otherwise records-only).
 *
 * Mail has two endpoints. A page posts a contact form to /go/contact,
 * which sends to env.CONTACT_TO and nowhere else. /go/email is for server
 * code: it needs env.GO_EMAIL_SECRET and answers no CORS preflight.
 *
 * What changes something or holds a visitor's data is first party: the
 * contact form, the newsletter routes, and the notify routes that are not
 * lists. They refuse a request from another site unless its origin is in
 * env.GO_ALLOWED_ORIGINS, and only such an origin gets a preflight answer.
 * The contact and newsletter routes take a form however it was sent, and
 * send a form posted without script to env.CONTACT_DONE_URL or
 * env.NEWSLETTER_DONE_URL (a path on your site), or show a small page.
 *
 * See ../README.md for setup and deployment.
 */

import { err, handlePreflight, requireKV } from './shared.js';
import { preflight } from './guard.js';
import {
  listMessages,
  patchMessage,
  createSubscription,
  deleteSubscription,
  listSubscriptions,
} from './notify.js';
import { getFeed } from './feed.js';
import { subscribe, unsubscribe, preferences } from './newsletter.js';
import { sendEmail } from './email.js';
import { submitContact, contactPreflight } from './contact.js';

/**
 * Tiny route table. The three lists anyone may read say 503 while the
 * storage is not bound, in the envelope and for every origin; the routes
 * that change something make the same check themselves, after theirs of
 * where the request came from.
 */
const routes = [
  ['GET',    /^\/go\/notify\/messages$/,           (req, env) => requireKV(env) ?? listMessages(req, env)],
  ['PATCH',  /^\/go\/notify\/messages\/([^/]+)$/,  (req, env, m) => patchMessage(req, env, m[1])],
  ['POST',   /^\/go\/notify\/subscribe$/,          (req, env) => createSubscription(req, env)],
  ['DELETE', /^\/go\/notify\/subscribe\/([^/]+)$/, (req, env, m) => deleteSubscription(req, env, m[1])],
  ['GET',    /^\/go\/notify\/subscribe$/,          (req, env) => requireKV(env) ?? listSubscriptions(req, env)],

  ['GET',    /^\/go\/feed$/,                       (req, env) => requireKV(env) ?? getFeed(req, env)],

  ['POST',   /^\/go\/newsletter\/subscribe$/,      (req, env) => subscribe(req, env)],
  ['POST',   /^\/go\/newsletter\/unsubscribe$/,    (req, env) => unsubscribe(req, env)],
  ['GET',    /^\/go\/newsletter\/preferences$/,    (req, env) => preferences(req, env)],

  ['POST',   /^\/go\/contact$/,                    (req, env) => submitContact(req, env)],
  ['POST',   /^\/go\/email$/,                      (req, env) => sendEmail(req, env)],
];

/**
 * The routes that are not for every origin, with the methods a preflight
 * from a listed origin is told about. /go/contact answers its own, and
 * /go/email answers none.
 *
 * A third entry names the methods of that path which are for every origin
 * all the same: the list of subscriptions is, creating one is not, and a
 * preflight is answered by the method it asks about.
 * @type {[RegExp, string, string?][]}
 */
const FIRST_PARTY = [
  [/^\/go\/newsletter\/(subscribe|unsubscribe)$/, 'POST, OPTIONS'],
  [/^\/go\/newsletter\/preferences$/, 'GET, OPTIONS'],
  [/^\/go\/notify\/messages\/[^/]+$/, 'PATCH, OPTIONS'],
  [/^\/go\/notify\/subscribe$/, 'GET, POST, OPTIONS', 'GET'],
  [/^\/go\/notify\/subscribe\/[^/]+$/, 'DELETE, OPTIONS'],
];

export default {
  /**
   * @param {Request} request
   * @param {{
   *   VB_KV: KVNamespace,
   *   RESEND_API_KEY?: string,
   *   RESEND_FROM?: string,
   *   NEWSLETTER_LISTS?: string,
   *   GO_EMAIL_SECRET?: string,
   *   CONTACT_TO?: string,
   *   CONTACT_DONE_URL?: string,
   *   NEWSLETTER_DONE_URL?: string,
   *   GO_ALLOWED_ORIGINS?: string,
   * }} env
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    const firstParty = FIRST_PARTY.find(([pattern]) => pattern.test(url.pathname));

    if (request.method === 'OPTIONS') {
      // The first-party routes answer a preflight for listed origins only,
      // and the internal mail sender answers none: no page may call it.
      if (url.pathname === '/go/contact') return contactPreflight(request, env);
      if (url.pathname === '/go/email') {
        return err(404, 'not_found', 'OPTIONS /go/email has no handler', { cors: false });
      }
      if (firstParty) return preflight(request, env, firstParty[1], firstParty[2]);
      return handlePreflight();
    }

    for (const [method, pattern, handler] of routes) {
      if (method !== request.method) continue;
      const match = pattern.exec(url.pathname);
      if (!match) continue;
      try {
        return await handler(request, env, match);
      } catch (e) {
        console.error('[handler error]', e);
        // The first-party routes are not for other origins, and say
        // nothing about a fault: no wildcard CORS header, no exception text.
        // A method that is for every origin on such a path (the list of
        // subscriptions) is answered as the other lists are.
        const open = (firstParty?.[2] ?? '').split(',').some((name) => name.trim() === request.method);
        if (url.pathname === '/go/contact' || url.pathname === '/go/email' || (firstParty && !open)) {
          return err(500, 'internal', 'Internal error', { cors: false });
        }
        return err(500, 'internal', e instanceof Error ? e.message : String(e));
      }
    }

    return err(404, 'not_found', `${request.method} ${url.pathname} has no handler`);
  },
};
