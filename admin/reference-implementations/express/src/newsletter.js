/**
 * /go/newsletter/* — list-based subscription management.
 *
 * Available lists are configured via env.NEWSLETTER_LISTS (comma-separated).
 * Default: weekly-digest, release-notes, security-alerts.
 *
 * The two POST routes answer a form, whichever way it was sent (the form
 * submission contract, section 11): a form with no script is redirected to
 * NEWSLETTER_DONE_URL, or shown a small page; a script gets JSON; what is
 * wrong with the fields is said as RFC 9457 problem details. A request
 * from another site is refused unless its origin is listed in
 * GO_ALLOWED_ORIGINS, and no answer here is for every origin: who is
 * subscribed to what is not for any page on the web to change or to read.
 *
 * Mount this before the app's own JSON parser and before any wildcard CORS
 * middleware: each route checks where the request came from, then reads
 * its body itself, with its own size limit.
 */

import express, { Router } from 'express';
import { err, wrap, toRequest, sendResponse } from './shared.js';
import { guard, preflight } from './guard.js';
import { readForm, acceptsHtml, seeOther, invalid, refuse, page, donePath, sameOriginReferer } from './form.js';
import { isAddress } from './email.js';

/** The largest request the POST routes read, in bytes. */
const BODY_LIMIT = 32768;

function getAvailableLists() {
  const raw = process.env.NEWSLETTER_LISTS || 'weekly-digest,release-notes,security-alerts';
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

/**
 * The email and the lists of a subscription form. A form sends one list as
 * text and several as a list; a script sends a list. Anything that is not
 * text counts as missing.
 *
 * @param {Record<string, unknown>} data - From readForm()
 * @param {string[] | null} offered - The lists that can be chosen; null when any id will do
 */
function readSubscription(data, offered) {
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  const named = Array.isArray(data.lists) ? data.lists : [data.lists];
  const asked = [...new Set(named.filter((id) => typeof id === 'string' && id.trim() !== '').map((id) => id.trim()))];
  const lists = offered ? asked.filter((id) => offered.includes(id)) : asked;

  const errors = [];
  if (!isAddress(email)) errors.push({ detail: 'Enter an email address like name@example.com.', pointer: '#/email' });
  if (lists.length === 0) errors.push({ detail: 'Choose at least one list.', pointer: '#/lists' });
  return errors.length ? { errors } : { email: email.toLowerCase(), lists };
}

export function newsletterRouter(store) {
  const r = Router();

  /**
   * The shared course of the two POST routes: the cross-site check, the
   * body, the fields, then the change itself.
   * @param {{ offeredOnly: boolean, refusal: string, title: string, message: string, change: (email: string, lists: string[]) => { status: number, body: unknown } }} route
   */
  const answerForm = ({ offeredOnly, refusal, title, message, change }) => [
    // 1. Where does the request come from? Nothing is read before this.
    (req, res, next) => {
      const access = guard(req);
      if (!access.allowed) return sendResponse(res, refuse(toRequest(req), 403, 'Requests from another site are not accepted.'));
      res.locals.cors = access.cors;
      next();
    },
    // 2. The body as bytes, whatever content type it claims.
    express.raw({ limit: BODY_LIMIT, type: () => true }),
    // 3. The form.
    wrap(async (req, res) => {
      const { cors } = res.locals;
      const request = toRequest(req);
      const form = await readForm(request, { limit: BODY_LIMIT });
      if (!form.ok) return sendResponse(res, refuse(request, form.status, form.detail, cors));
      // A POST that asks to be read as a PUT or a DELETE (`_method`) is neither of these two routes.
      if (form.method !== 'POST') return sendResponse(res, refuse(request, 405, 'This address takes a POST.', { ...cors, Allow: 'POST' }));

      const read = readSubscription(form.data, offeredOnly ? getAvailableLists() : null);
      if (read.errors) return sendResponse(res, invalid(request, { detail: refusal, errors: read.errors }, { headers: cors }));

      const done = change(read.email, read.lists);
      if (!acceptsHtml(request)) return res.set(cors).status(done.status).json(done.body);

      const to = donePath(process.env.NEWSLETTER_DONE_URL, 'NEWSLETTER_DONE_URL');
      if (to) return sendResponse(res, seeOther(request, to, cors));
      return sendResponse(res, page(200, { title, messages: [message], onward: sameOriginReferer(request) }, cors));
    }),
  ];

  r.options('/subscribe', (req, res) => preflight(req, res, 'POST, OPTIONS'));
  r.post('/subscribe', ...answerForm({
    offeredOnly: true,
    refusal: 'You were not subscribed.',
    title: 'You are subscribed',
    message: 'Thank you. You will hear from us.',
    change: (email, lists) => {
      const set = store.getNewsletterSubs(email);
      for (const list of lists) set.add(list);
      store.putNewsletterSubs(email, set);
      return { status: 201, body: { status: 'subscribed', lists: [...set] } };
    },
  }));

  r.options('/unsubscribe', (req, res) => preflight(req, res, 'POST, OPTIONS'));
  r.post('/unsubscribe', ...answerForm({
    // A list that is no longer offered can still be left.
    offeredOnly: false,
    refusal: 'Nothing was changed.',
    title: 'You are unsubscribed',
    message: 'You will not hear from us on those lists again.',
    change: (email, lists) => {
      const set = store.getNewsletterSubs(email);
      for (const list of lists) set.delete(list);
      store.putNewsletterSubs(email, set);
      return { status: 200, body: { status: 'unsubscribed', lists } };
    },
  }));

  r.options('/preferences', (req, res) => preflight(req, res, 'GET, OPTIONS'));
  r.get('/preferences', wrap(async (req, res) => {
    // Readable by this origin and by a listed one, which the answer names.
    res.set(/** @type {{ cors: Record<string, string> }} */ (guard(req)).cors);
    const email = req.query.email;
    if (!email) return err(res, 400, 'invalid_input', 'email query param required');
    const set = store.getNewsletterSubs(String(email).toLowerCase());
    res.json({ subscriptions: [...set], available: getAvailableLists() });
  }));

  // A body the parser refused (too large, an encoding it does not support,
  // broken compression) is the caller's error: a page for a form posted
  // without script, a problem response otherwise, never a 500.
  // eslint-disable-next-line no-unused-vars
  r.use((errObj, req, res, _next) => {
    const request = toRequest(req);
    const status = Number(errObj?.status ?? errObj?.statusCode);
    if (status === 413) return sendResponse(res, refuse(request, 413, 'The request is larger than 32 KB.', res.locals.cors));
    if (status >= 400 && status < 500) return sendResponse(res, refuse(request, status, 'The body could not be read.', res.locals.cors));
    console.error('[newsletter error]', errObj);
    return sendResponse(res, refuse(request, 500, 'Something went wrong on the server.'));
  });

  return r;
}
