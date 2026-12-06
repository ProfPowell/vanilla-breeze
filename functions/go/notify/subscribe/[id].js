/**
 * DELETE /go/notify/subscribe/:id — remove a subscription.
 *
 * First party: the handler refuses a request from another site, and only
 * an origin listed in GO_ALLOWED_ORIGINS gets a preflight answer.
 */

import { deleteSubscription } from '../../../_lib/go/notify.js';
import { preflight } from '../../../_lib/go/guard.js';

export const onRequestOptions = ({ request, env }) => preflight(request, env, 'DELETE, OPTIONS');
export const onRequestDelete = ({ request, env, params }) => deleteSubscription(request, env, params.id);
