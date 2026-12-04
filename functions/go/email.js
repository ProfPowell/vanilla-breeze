/**
 * POST /go/email — the internal mail sender. Server code only: it needs
 * `Authorization: Bearer <GO_EMAIL_SECRET>`. A page posts a contact form
 * to /go/contact instead.
 */

import { sendEmail } from '../_lib/go/email.js';

export const onRequestPost = ({ request, env }) => sendEmail(request, env);

/**
 * A preflight is refused here, with no CORS header, so no page on any
 * origin can call the endpoint. Without this handler the static host
 * answers the OPTIONS itself, and its answer carries
 * `Access-Control-Allow-Origin: *`.
 */
export const onRequestOptions = () => new Response(null, { status: 405, headers: { Allow: 'POST' } });
