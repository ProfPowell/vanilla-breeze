/**
 * GET /go/newsletter/preferences?email=… — list a user's subscriptions.
 */

import { preferences } from '../../_lib/go/newsletter.js';
import { preflight } from '../../_lib/go/guard.js';

export const onRequestOptions = ({ request, env }) => preflight(request, env, 'GET, OPTIONS');
export const onRequestGet = ({ request, env }) => preferences(request, env);
