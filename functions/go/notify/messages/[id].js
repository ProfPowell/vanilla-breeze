/**
 * PATCH /go/notify/messages/:id — mark a message read or dismissed.
 *
 * First party: the handler refuses a request from another site, and only
 * an origin listed in GO_ALLOWED_ORIGINS gets a preflight answer.
 */

import { patchMessage } from '../../../_lib/go/notify.js';
import { preflight } from '../../../_lib/go/guard.js';

export const onRequestOptions = ({ request, env }) => preflight(request, env, 'PATCH, OPTIONS');
export const onRequestPatch = ({ request, env, params }) => patchMessage(request, env, params.id);
