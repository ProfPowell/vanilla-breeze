# Reference implementations

Starter backends for the [`/go/*` service contracts](../../site/src/pages/docs/extensibility/service-contracts.html).
Each lives in its own subdirectory and follows the JSON shapes defined
in the contract docs verbatim.

| Directory | Purpose | Status |
|-----------|---------|--------|
| [`dev-stub/`](./dev-stub/) | Single-file Node.js script with in-memory storage. Develop against it locally. | shipped |
| [`cloudflare/`](./cloudflare/) | One Cloudflare Worker, single KV namespace, optional Resend transport for email. Deploy with `wrangler deploy`. | shipped |
| [`express/`](./express/) | One Express app, four routers, pluggable storage adapter (in-memory default, Postgres example), optional Nodemailer SMTP transport. `npm start`. | shipped |

These are not the only ways to implement the contracts — they are
starter kits. A backend in any language that respects the JSON shapes
will work with the `VBService` client.

All three treat a form as the [form submission contract](../specs/form-submission-v1.md)
asks a server to (its section 11). `/go/contact` and the two newsletter
POST routes take urlencoded, multipart and JSON; they answer a form
posted without script with a redirect or a page, and a script with JSON;
and every route that changes something refuses a request from another
site. The Cloudflare and Express kits use the library's own helper for
this (`src/form.js`, a copy of `functions/_lib/go/form.js`, checked by a
test); the development stub writes the same rules out in its one file.
