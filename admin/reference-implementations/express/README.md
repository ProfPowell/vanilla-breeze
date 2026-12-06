# Express middleware — VB /go/* reference implementation

Single Express app that mounts every endpoint from
[`/docs/extensibility/service-contracts/`](../../../site/src/pages/docs/extensibility/service-contracts.html).
One pluggable storage adapter (in-memory by default), Nodemailer for
email, zero hidden dependencies.

This is **a starter kit**, not VB's own production deployment. The
contract is the source of truth — any backend that respects the JSON
shapes will work with the `VBService` client.

## What's here

```
express/
├── README.md
├── package.json       ← express + cors; nodemailer is optional
└── src/
    ├── index.js       ← app entry: mounts the five routers + 404 + error handler
    ├── shared.js      ← err() / wrap() / newId() helpers
    ├── guard.js       ← cross-site check, CORS for listed origins
    ├── store.js       ← createInMemoryStore({ seed }) — swap for a real adapter
    ├── notify.js      ← notifyRouter(store) — list/patch messages, subscribe CRUD
    ├── feed.js        ← feedRouter(store) — GET /go/feed
    ├── newsletter.js  ← newsletterRouter(store) — subscribe/unsubscribe/preferences
    ├── contact.js     ← contactRouter(store) — POST /go/contact, the public contact form
    └── email.js       ← emailRouter(store) — internal sender, Nodemailer transport
```

## Setup

```bash
cd admin/reference-implementations/express
npm install
npm start                       # default port 3020
PORT=3020 npm start             # explicit port
npm run dev                     # node --watch for hot reload
```

The server seeds one notification (`release-3.0`) and one feed entry
(`v3.0`) so `<notification-wc>` renders content out of the box.

## Wire up `VBService`

```html
<script>
  window.vbServiceConfig = { baseUrl: 'http://localhost:3020/go' };
</script>
<script type="module">
  import { VBService } from '/src/lib/vb-service.js';
  if (window.vbServiceConfig) VBService.configure(window.vbServiceConfig);
</script>
```

CORS is wide-open (`Access-Control-Allow-Origin: *`) on what anyone may
read: the two lists under `/go/notify` and `/go/feed`. Everything that
changes something, or holds a visitor's data, is first party: the mail
endpoints, `/go/newsletter/*`, and the notify routes that are not lists
(`PATCH /go/notify/messages/:id`, `POST` and `DELETE /go/notify/subscribe`).
Those are mounted before the wildcard middleware and never get it. They
refuse a request from another site unless its origin is in
`GO_ALLOWED_ORIGINS`.

## Forms: with and without script

`/go/contact` and the two newsletter POST routes take a form however it
was sent: urlencoded or multipart (what a browser posts on its own) and
JSON (what a script may send). They follow the
[form submission contract](../../specs/form-submission-v1.md), section 11,
through `src/form.js`, which is the library's own helper, unchanged:

| The request | A valid form | An invalid one |
|---|---|---|
| A browser navigating (a form with no script) | 303 to `CONTACT_DONE_URL` / `NEWSLETTER_DONE_URL`, or a small page | 422, a page that lists what is wrong |
| A script that accepts HTML (`data-submit="fetch"`) | 204 with `Location`, or that small page | 422, RFC 9457 problem JSON |
| Any other client | the JSON it always got (`202 { status: 'queued', id }`, `201 { status: 'subscribed', lists }`) | 422, problem JSON |

`CONTACT_DONE_URL` and `NEWSLETTER_DONE_URL` are paths on your own site
(they start with one `/`). Any other value is not used, and the log says
so: a full address there could send a visitor to another site. A
character outside ASCII may be written as it is (`/danke/schön`); it is
sent percent-encoded. With neither set, the answer is a small page with
a link back to the page the form was posted from.

**Behind a proxy that ends TLS** (nginx, a load balancer, most hosts),
tell Express so: `app.set('trust proxy', 1)` in `src/index.js`, with the
number of proxies in front of it. The kit builds its own address from
the request, and without this it takes itself for `http://…` while the
browser says `https://…`. The pages it writes then lose their link back
to the form, because the page the form came from no longer looks like
one of the site's own.

## Mail: two endpoints

**`POST /go/contact` is the one a page calls.** It takes the contact
form's fields (`name`, `email`, `subject`, `message`) and sends them to
the address in `CONTACT_TO`. Nothing in the request can change the
recipient or the template, so the endpoint cannot be used to send mail
to anyone else. Its errors are RFC 9457 problem details.

**`POST /go/email` is for server code only.** It takes
`{ to, template, data }` and requires
`Authorization: Bearer <GO_EMAIL_SECRET>`. It answers no preflight.
Never put the secret in a page. Code running in this app calls
`queueEmail(store, message)` from `src/email.js` directly.

Before this split, `/go/email` took a recipient from any caller, which
made a deployment with an SMTP account an open relay.

| Variable | Purpose |
|----------|---------|
| `CONTACT_TO` | The inbox `/go/contact` sends to: one address, with no name. Unset: the endpoint answers 503 |
| `GO_EMAIL_SECRET` | Bearer token `/go/email` requires. Unset, or shorter than 16 characters: it answers 401 to everyone, before reading anything |
| `GO_EMAIL_RECORD_ONLY` | Set to `1` in development: messages are kept in the store and not sent, and no SMTP account is needed |
| `GO_DEBUG` | Set to `1` to mount `GET /go/__debug/state`. It returns every recorded message, so it is off by default |
| `GO_ALLOWED_ORIGINS` | Comma-separated origins, other than this server's own, that may use the first-party routes. Empty by default |
| `CONTACT_DONE_URL` | A path on your site that a visitor is sent to after `/go/contact` has taken a form posted without script. Unset: a small page |
| `NEWSLETTER_DONE_URL` | The same, for the two newsletter POST routes |

A request from another site is refused. If your pages are served from a
different origin than this app, list that origin in `GO_ALLOWED_ORIGINS`;
it then gets a CORS header naming it, and a preflight answer.

## Email transport

Out of the box the mail endpoints are **closed**: with no way to
deliver, they accept nothing (503), so a form never reports "sent" for a
message nobody will receive. For development, ask for record-only mode
by name:

```bash
GO_EMAIL_RECORD_ONLY=1 GO_DEBUG=1 CONTACT_TO=owner@example.com npm start
```

A message is then stored in the in-memory audit log and nothing is sent.
To deliver real email via SMTP:

```bash
npm install nodemailer
EMAIL_SMTP_URL='smtps://user:pass@smtp.example.com:465' \
EMAIL_FROM='noreply@example.com' \
  npm start
```

The handler lazy-loads `nodemailer` so the dev path stays zero-dependency
when stub mode is enough.

Switch to Resend/Postmark/SES by replacing the Nodemailer block in
`src/email.js` — same shape, different client. The four built-in template
renderers (`page-watch-update`, `goodurl-digest`, `contact-form`,
`newsletter-welcome`) live in the same file.

## Storage swap (Postgres / Redis / KV / …)

`src/store.js` defines the adapter contract:

```js
{
  listMessages(),
  getMessage(id), putMessage(msg),
  listSubscriptions(), getSubscription(id), putSubscription(sub),
  deleteSubscription(id),
  listFeed(), putFeedEntry(entry),
  getNewsletterSubs(email), putNewsletterSubs(email, set),
  putEmail(record), getEmail(id),
  dump(),
}
```

Implement the same shape against your store of choice and pass it to the
routers in `src/index.js`. Example sketch for `pg`:

```js
import { Pool } from 'pg';
import { createInMemoryStore } from './store.js';

export function createPostgresStore() {
  const pool = new Pool();
  return {
    async listMessages() {
      const { rows } = await pool.query('select * from notifications where dismissed = false');
      return rows;
    },
    async getMessage(id) {
      const { rows } = await pool.query('select * from notifications where id = $1', [id]);
      return rows[0] ?? null;
    },
    // … rest of the contract
  };
}
```

The handlers already `await` every store call, so async adapters are
the natural fit.

## Curl tour

```bash
# List the seeded notification
curl -s http://localhost:3020/go/notify/messages | jq

# Mark one as read
curl -s -X PATCH http://localhost:3020/go/notify/messages/release-3.0 \
  -H 'content-type: application/json' \
  -d '{"read": true}'

# Subscribe to page-watch
curl -s -X POST http://localhost:3020/go/notify/subscribe \
  -H 'content-type: application/json' \
  -d '{"url":"/docs/getting-started","type":"page-watch","notify":["panel"]}'

# Newsletter
curl -s -X POST http://localhost:3020/go/newsletter/subscribe \
  -H 'content-type: application/json' \
  -d '{"email":"a@example.com","lists":["weekly-digest"]}'
curl -s 'http://localhost:3020/go/newsletter/preferences?email=a@example.com' | jq

# Contact form — what a page sends. Start the server with
# CONTACT_TO=owner@example.com GO_EMAIL_RECORD_ONLY=1; the recipient is
# that address whatever the request says.
curl -s -X POST http://localhost:3020/go/contact \
  -H 'content-type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","subject":"Hello","message":"hi"}'

# Email — for server code only. Start the server with
# GO_EMAIL_SECRET=a-long-random-value-here; without the header (or the
# variable) this answers 401.
curl -s -X POST http://localhost:3020/go/email \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer a-long-random-value-here' \
  -d '{"to":"x@example.com","template":"newsletter-welcome","data":{"lists":["release-notes"]}}'

# Inspect everything (start the server with GO_DEBUG=1)
curl -s http://localhost:3020/go/__debug/state | jq
```

## Limitations

- **In-memory by default.** State resets on restart. Swap the store
  for a real backend before relying on persistence.
- **No user auth.** Only `/go/email` checks a secret. Add an Express
  middleware in front of the other routers if the contracts need
  authentication.
- **No rate limiting.** `/go/contact` is public, so anyone can fill your
  inbox. Use `express-rate-limit` (or whatever your ingress provides)
  before hitting these handlers in production.
- **The cross-site check is not a login.** It keeps another site from
  using a visitor's browser against these routes. A script that is not a
  browser sends no such headers, and passes: anyone who knows an address
  can still read or change its newsletter subscriptions.
- **Single-tenant.** `notify` and `feed` use a single global namespace.
  Add per-user keys in your storage adapter if you need isolation.
