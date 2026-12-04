/**
 * POST /go/email — the internal mail sender. Server code only: it needs
 * `Authorization: Bearer <GO_EMAIL_SECRET>` and answers no CORS preflight.
 * A page posts a contact form to /go/contact instead.
 */

import { sendEmail } from '../_lib/go/email.js';

export const onRequestPost = ({ request, env }) => sendEmail(request, env);
