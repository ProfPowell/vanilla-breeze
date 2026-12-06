/**
 * /go/notify/subscribe — list (GET) and create (POST) subscriptions.
 *
 * The list is for every origin, and so is a preflight that asks about it.
 * Creating one is first party: the handler refuses a request from another
 * site, and only an origin listed in GO_ALLOWED_ORIGINS gets an answer to
 * a preflight that asks about it.
 */

import { createSubscription, listSubscriptions } from '../../../_lib/go/notify.js';
import { preflight } from '../../../_lib/go/guard.js';
import { requireKV } from '../../../_lib/go/shared.js';

export const onRequestOptions = ({ request, env }) => preflight(request, env, 'GET, POST, OPTIONS', 'GET');

export async function onRequestGet({ request, env }) {
  return requireKV(env) ?? listSubscriptions(request, env);
}

export const onRequestPost = ({ request, env }) => createSubscription(request, env);
