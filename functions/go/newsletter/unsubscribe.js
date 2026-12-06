/**
 * POST /go/newsletter/unsubscribe — remove an email from one or more lists.
 */

import { unsubscribe } from '../../_lib/go/newsletter.js';
import { preflight } from '../../_lib/go/guard.js';

export const onRequestOptions = ({ request, env }) => preflight(request, env, 'POST, OPTIONS');
export const onRequestPost = ({ request, env }) => unsubscribe(request, env);
