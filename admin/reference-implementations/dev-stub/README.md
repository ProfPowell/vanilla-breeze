# /go/* dev stub

Single-file Node.js server that implements every endpoint from
[`/docs/extensibility/service-contracts/`](../../../site/src/pages/docs/extensibility/service-contracts.html).
In-memory storage, no dependencies, seeded with sample data so
`<notification-wc>` and friends have something to render the moment
you point them at it.

This is a **development convenience**, not a production reference. For
real backends use the upcoming Cloudflare Worker or Express
implementations (see the related beads in the April-13 plan).

## Run it

```bash
node admin/reference-implementations/dev-stub/server.mjs
# or pick a port
PORT=3010 node admin/reference-implementations/dev-stub/server.mjs
```

Default port: **3010**.

## Wire it up from the browser

The stub sends `Access-Control-Allow-Origin: *` on what anyone may read
(`GET /go/notify/messages`, `GET /go/notify/subscribe`, `GET /go/feed`).

Everything that changes something, or holds a visitor's data, follows
the real contract instead: `/go/contact`, `/go/newsletter/*`, and the
notify routes that are not lists. They accept a request from the stub's
own origin and from the origins in `GO_ALLOWED_ORIGINS`, which defaults
to `https://vb.test`, so a page served there can reach
`http://localhost:3010` without proxy gymnastics. `/go/email` is for
server code and is closed until you set `GO_EMAIL_SECRET`.

`/go/contact` and the two newsletter POST routes take a form however it
was sent (urlencoded, multipart or JSON). A form posted without script
is sent to `CONTACT_DONE_URL` or `NEWSLETTER_DONE_URL`, or shown a small
page; a script gets JSON, and RFC 9457 problem JSON for what is wrong.
The stub reads flat field names only.

| Variable | Default | Purpose |
|----------|---------|---------|
| `CONTACT_TO` | `dev-inbox@example.test` | The inbox `/go/contact` records messages for |
| `GO_ALLOWED_ORIGINS` | `https://vb.test` | Comma-separated origins that may use the first-party routes |
| `CONTACT_DONE_URL` | none | A path on your site (it starts with one `/`) to send a visitor to after a contact form posted without script. A character outside ASCII is sent percent-encoded. Unset: a small page with a link back to the form's page |
| `NEWSLETTER_DONE_URL` | none | The same, for the two newsletter POST routes |
| `GO_EMAIL_SECRET` | none | Bearer token `/go/email` requires; unset, or shorter than 16 characters, means 401 for everyone |

```html
<script>
  window.vbServiceConfig = { baseUrl: 'http://localhost:3010/go' };
</script>
<script type="module">
  import { VBService } from '/src/lib/vb-service.js';
  if (window.vbServiceConfig) VBService.configure(window.vbServiceConfig);
</script>
```

Or hand the URL directly to a component:

```html
<notification-wc src="http://localhost:3010/go/notify/messages" toast-new>
  <!-- static fallback children -->
</notification-wc>
```

## Endpoints

Mirror [`/docs/extensibility/service-contracts/`](../../../site/src/pages/docs/extensibility/service-contracts.html)
verbatim. Quick curl tour:

```bash
# Notifications — seeded with three sample entries
curl -s http://localhost:3010/go/notify/messages | jq

# Mark one read
curl -s -X PATCH http://localhost:3010/go/notify/messages/release-3.0 \
  -H 'content-type: application/json' \
  -d '{"read": true}'

# Subscribe to page-watch
curl -s -X POST http://localhost:3010/go/notify/subscribe \
  -H 'content-type: application/json' \
  -d '{"url":"/docs/getting-started","type":"page-watch","notify":["panel"]}'

# List subscriptions
curl -s http://localhost:3010/go/notify/subscribe | jq

# Feed (changelog)
curl -s http://localhost:3010/go/feed | jq

# Newsletter
curl -s -X POST http://localhost:3010/go/newsletter/subscribe \
  -H 'content-type: application/json' \
  -d '{"email":"a@example.com","lists":["weekly-digest"]}'
curl -s 'http://localhost:3010/go/newsletter/preferences?email=a@example.com' | jq

# Contact form — what a page sends. The recipient is CONTACT_TO, whatever
# the request says. The stub logs to stdout instead of sending.
curl -s -X POST http://localhost:3010/go/contact \
  -H 'content-type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","subject":"Hello","message":"hi"}'

# Email — for server code only. Start the stub with
# GO_EMAIL_SECRET=a-long-random-value-here; without the header (or the
# variable) this answers 401.
curl -s -X POST http://localhost:3010/go/email \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer a-long-random-value-here' \
  -d '{"to":"user@example.com","template":"newsletter-welcome","data":{"lists":["release-notes"]}}'
```

## Inspecting state

`GET /go/__debug/state` returns every in-memory collection (notifications,
subscriptions, feed, newsletter subs, sent emails). Useful when debugging
why a UI is showing stale data — restart the script to wipe. It sends no
CORS header, because it holds every recorded message: read it with curl,
not from a page.

## Limitations

- **No persistence.** State resets on every restart.
- **No user auth.** Only `/go/email` checks a secret. Pretend whatever
  sits in front of this in production rejects unauthenticated requests
  to the rest; the stub does not.
- **Which origins may use the first-party routes.** The stub's own, and
  `https://vb.test`. Change the list with
  `GO_ALLOWED_ORIGINS='https://a.test,https://b.test'`. A real backend
  lists none by default. The lists anyone may read accept any origin.
- **No rate limiting.**
- **No email actually sent.** `/go/contact` and `/go/email` log to stdout
  and queue an in-memory record. Use the Cloudflare or Express ref
  implementation for real Sendgrid/Postmark/SES delivery.
- **Single seed user.** `/go/notify/*` doesn't model multiple users —
  notifications are global.

## When to graduate

Move off the stub once you need any of:

- Persistence across restarts → Cloudflare Worker (KV) or Express + Postgres
- Real email delivery → either ref implementation
- Multi-tenancy / per-user notifications → roll your own
- Rate limiting / auth → either ref implementation
