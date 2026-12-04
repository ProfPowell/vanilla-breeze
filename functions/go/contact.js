/**
 * POST /go/contact — a contact form, sent to the inbox in CONTACT_TO.
 */

import { submitContact, contactPreflight } from '../_lib/go/contact.js';

export const onRequestOptions = ({ request, env }) => contactPreflight(request, env);
export const onRequestPost = ({ request, env }) => submitContact(request, env);
