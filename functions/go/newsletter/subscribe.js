/**
 * POST /go/newsletter/subscribe — add an email to one or more lists.
 */

import { subscribe } from '../../_lib/go/newsletter.js';
import { preflight } from '../../_lib/go/guard.js';

export const onRequestOptions = ({ request, env }) => preflight(request, env, 'POST, OPTIONS');
export const onRequestPost = ({ request, env }) => subscribe(request, env);
