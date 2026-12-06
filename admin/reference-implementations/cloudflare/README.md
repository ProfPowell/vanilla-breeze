# Cloudflare Worker — VB /go/* reference implementation

Single-file Worker that implements every endpoint from
[`/docs/extensibility/service-contracts/`](../../../site/src/pages/docs/extensibility/service-contracts.html)
on top of one KV namespace. Deploy as-is, then iterate.

This is **a starter kit**, not VB's own production deployment. The
contract is the source of truth — any backend that respects the JSON
shapes will work with the `VBService` client.

## What's here

```
cloudflare/
├── README.md          ← this file
├── wrangler.toml      ← Worker + KV binding template
├── package.json       ← wrangler devDependency
└── src/
    ├── index.js       ← router (regex-based, ~50 lines)
    ├── shared.js      ← JSON / error / CORS / id helpers
    ├── guard.js       ← cross-site check, CORS for listed origins
    ├── problem.js     ← RFC 9457 error responses
    ├── notify.js      ← /go/notify/messages, /subscribe
    ├── feed.js        ← /go/feed
    ├── newsletter.js  ← /go/newsletter/{subscribe,unsubscribe,preferences}
    ├── contact.js     ← /go/contact — the public contact form
    └── email.js       ← /go/email — internal sender, Resend transport (configurable)
```

## Setup

```bash
# 1. Install wrangler (local devDependency or globally)
npm install

# 2. Create the KV namespace and copy the id into wrangler.toml
npx wrangler kv namespace create VB_KV
# → "id": "abc123…"

# 3. (Optional) configure email delivery via Resend
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put RESEND_FROM   # e.g. "noreply@yourdomain.com"

# 4. (Optional) turn on the contact form: the inbox it sends to
npx wrangler secret put CONTACT_TO    # e.g. "hello@yourdomain.com"

# 5. (Optional) let your own server code send mail through /go/email.
#    Use a long random value: fewer than 16 characters counts as unset.
npx wrangler secret put GO_EMAIL_SECRET

# 6. Run locally
npx wrangler dev
# Worker comes up at http://localhost:8787 — same paths as production

# 7. Deploy
npx wrangler deploy
```

Unset means closed. `/go/contact` answers 503 until it has both
`CONTACT_TO` and a mail transport (step 3). Without `GO_EMAIL_SECRET`,
`/go/email` answers 401 to everyone. On a staging deployment that should
not send mail, set `GO_EMAIL_RECORD_ONLY` to `1`: messages are then
recorded in KV and not sent, and no transport is needed.

## Storage layout (single KV namespace, prefix-keyed)

| Prefix | Contents |
|--------|----------|
| `msg:{id}` | Notification record (per `/go/notify/messages`) |
| `index:msgs` | JSON array of all notification ids |
| `sub:{id}` | Page-watch / topic subscription record |
| `index:subs` | JSON array of all subscription ids |
| `feed:{id}` | Changelog entry (write via the helper exported from `feed.js`) |
| `index:feed` | JSON array of feed entry ids |
| `newsletter:{email}` | JSON array of list ids the email is subscribed to |
| `email:{id}` | 30-day TTL audit log of every message queued by `/go/contact` or `/go/email` (status, provider id, errors) |

For multi-user scenarios you'd want per-user index keys (e.g.
`index:msgs:{userId}`) and an auth layer in front of the Worker. This
starter intentionally keeps a single global namespace so you can stand
it up in five minutes.

## Wire up `VBService`

```html
<script>
  window.vbServiceConfig = { baseUrl: 'https://yourdomain.com/go' };
</script>
```

```js
import { VBService } from '/src/lib/vb-service.js';
if (window.vbServiceConfig) VBService.configure(window.vbServiceConfig);

const notify = new VBService('notify');
await notify.get('/messages');                 // list
await notify.patch('/messages/release-3.0', { read: true });
```

## Mail: two endpoints

**`POST /go/contact` is the one a page calls.** It takes the contact
form's fields (`name`, `email`, `subject`, `message`) and sends them to
the address in `CONTACT_TO`. Nothing in the request can change the
recipient or the template, so the endpoint cannot be used to send mail
to anyone else. Its errors are RFC 9457 problem details.

**`POST /go/email` is for server code only.** It takes
`{ to, template, data }` and requires
`Authorization: Bearer <GO_EMAIL_SECRET>`. It sends no CORS headers and
answers no preflight. Never put the secret in a page. Code running in
this Worker calls `queueEmail(env, message)` from `src/email.js`
directly.

Before this split, `/go/email` took a recipient from any caller, which
made a deployment with a mail key an open relay.

### Other origins

Everything that changes something, or holds a visitor's data, is first
party: `/go/contact`, `/go/newsletter/*`, and the notify routes that are
not lists (`PATCH /go/notify/messages/:id`, `POST` and `DELETE
/go/notify/subscribe`). A request to them from another site is refused.
If your pages are on a different origin from this Worker, list that
origin:

```toml
[vars]
GO_ALLOWED_ORIGINS = "https://www.yourdomain.com"
```

Listed origins get a CORS header naming them, and a preflight answer.
The list is empty by default. The lists anyone may read
(`GET /go/notify/messages`, `GET /go/notify/subscribe`, `GET /go/feed`)
answer every origin.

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

```toml
[vars]
CONTACT_DONE_URL = "/contact/thanks/"
NEWSLETTER_DONE_URL = "/newsletter/thanks/"
```

Both are paths on your own site (they start with one `/`). Any other
value is not used, and the log says so: a full address there could send
a visitor to another site. A character outside ASCII may be written as
it is (`/danke/schön`); it is sent percent-encoded.

With neither set, the answer to the form is a small page with a link
back to the page it was posted from. Name a page when you can: the
browser then lands on an address of its own, and a reload does not send
the form again.

## Email transport

The Worker sends through **[Resend](https://resend.com)** when both
`RESEND_API_KEY` and `RESEND_FROM` are set. Without them the mail
endpoints accept nothing (503): a message is never reported as queued
when nobody will receive it. Record-only mode (`GO_EMAIL_RECORD_ONLY=1`)
is the exception, and has to be asked for. Every accepted message leaves
an audit record in KV under `email:{id}`. Swap to Postmark/Sendgrid/SES
by editing `src/email.js#deliverViaResend` — same shape, different fetch.

## Built-in templates

`src/email.js` ships a tiny renderer for the four templates VB names
in the contracts:

- `page-watch-update`
- `goodurl-digest`
- `contact-form`
- `newsletter-welcome`

Replace the renderers (or the whole template registry) with your own
HTML/markdown/MJML pipeline as needed. A template name that is not in
the registry is refused.

## Adding endpoints

`src/index.js` is a regex route table:

```js
['POST', /^\/go\/yours\/something$/, (req, env) => yourHandler(req, env)],
```

Add the handler in a new module, import it in `index.js`, push a row
to `routes`. CORS, JSON, and the error envelope come from `shared.js`.

## How VB uses this on its own docs site

The vanilla-breeze docs site (Cloudflare Pages) ships these contracts as
**Pages Functions** under `functions/go/*`, with the route handlers
copied verbatim into `functions/_lib/go/*`. That keeps the source files
short — each `functions/go/*.js` is a thin wrapper that delegates to
the same handler this Worker uses.

To stand it up on a new Pages project:

```bash
# 1. KV
wrangler kv namespace create VB_KV          # copy id into wrangler.toml
# 2. Optional email transport, contact inbox and server secret
wrangler pages secret put RESEND_API_KEY
wrangler pages secret put RESEND_FROM
wrangler pages secret put CONTACT_TO
wrangler pages secret put GO_EMAIL_SECRET
# 3. Bind VB_KV in Pages dashboard → Settings → Functions

# 4. Seed an initial notification so the bell shows something
wrangler kv key put --binding=VB_KV "msg:welcome" \
  '{"id":"welcome","type":"update","title":"Welcome","body":"Hi.","date":"2026-04-21T00:00:00Z","read":false,"dismissed":false,"priority":"normal"}'
wrangler kv key put --binding=VB_KV "index:msgs" '["welcome"]'
```

Until the binding is provisioned, the notify and feed endpoints return a
clean 503 (`service_unavailable`) instead of a 500 — the runtime guard
lives in `functions/_lib/go/shared.js#requireKV` — and the newsletter
routes answer 503 with "The newsletter is not set up on this site." (a
page for a form posted without script, a problem response otherwise).
The two mail endpoints stay closed as described above (401 and 503).

## Limitations

- Single KV namespace shared across all services. Hot keys can hit KV
  write limits (1/sec/key). Split namespaces if you need throughput.
- No user auth. Only `/go/email` checks a secret. Add `Authorization`
  header validation in `index.js#fetch` before the route lookup for the
  rest.
- No rate limiting. `/go/contact` is public, so anyone can fill your
  inbox. Use Cloudflare Workers' built-in rate limit binding or a
  Durable Object if you need per-user/per-IP caps.
- The cross-site check is not a login. It keeps another site from using
  a visitor's browser against these routes. A script that is not a
  browser sends no such headers, and passes: anyone who knows an address
  can still read or change its newsletter subscriptions.
- No background workers. Page-watch server-side polling (re-checking
  watched pages and writing change notifications) needs a Cron Trigger
  — out of scope for this starter; see `src/notify.js#pushNotification`
  for the helper a cron handler would call.
