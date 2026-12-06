/**
 * VB /go/* — Express reference implementation entry point.
 *
 * One Express app mounts every reserved /go/ endpoint against a single
 * pluggable storage adapter (in-memory by default).
 *
 *   node src/index.js
 *   PORT=3020 node src/index.js
 *
 * See ../README.md for setup and Postgres swap notes.
 */

import express from 'express';
import cors from 'cors';

import { createInMemoryStore } from './store.js';
import { notifyRouter } from './notify.js';
import { feedRouter } from './feed.js';
import { newsletterRouter } from './newsletter.js';
import { emailRouter, deliveryMode, serverSecret, isOn, MIN_SECRET_LENGTH } from './email.js';
import { contactRouter, contactInbox } from './contact.js';

const PORT = Number(process.env.PORT ?? 3020);

const seed = {
  notifications: {
    'release-3.0': {
      id: 'release-3.0',
      type: 'update',
      title: 'v3.0 Released',
      body: 'New notification system and service layer.',
      url: '/changelog#v3',
      date: '2026-04-10T00:00:00Z',
      read: false,
      dismissed: false,
      priority: 'normal',
      expires: null,
    },
  },
  feed: {
    'v3.0': {
      id: 'v3.0',
      type: 'update',
      title: 'v3.0 — Notification System',
      body: 'New notification panel and service layer.',
      url: '/changelog#v3.0',
      date: '2026-04-10',
    },
  },
};

const store = createInMemoryStore(seed);

const app = express();
app.disable('x-powered-by');

// The first-party endpoints come first: before the JSON parser, because
// each reads its own body only after its own check, and before the
// wildcard CORS below, which must never apply to them.
//   /go/contact     the one a page calls. It checks where the request came
//                   from, then reads its body (32 KB limit).
//   /go/email       for server code only: bearer secret, no preflight answer.
//   /go/newsletter  a visitor's subscriptions: this origin and the listed ones.
//   /go/notify      its two lists are for every origin; the routes that
//                   change something are first party. The router sets
//                   each route's own CORS.
app.use('/go/contact', contactRouter(store));
app.use('/go/email', emailRouter(store));
app.use('/go/newsletter', newsletterRouter(store));
app.use('/go/notify', notifyRouter(store));

// Inspector endpoint (dev convenience, not in the contract). It returns
// every recorded message, so it exists only when asked for by name, and
// it sits before the CORS middleware: no page on another origin reads it.
const DEBUG = isOn(process.env.GO_DEBUG);
if (DEBUG) app.get('/go/__debug/state', (_req, res) => res.json(store.dump()));

app.use(express.json({ limit: '64kb' }));

// What is left is read-only and for any origin. Lock this down before
// deploying if it should not be public either.
app.use(cors({ origin: '*', methods: ['GET', 'OPTIONS'] }));

// Mount the remaining service routers under /go/*
app.use('/go/feed', feedRouter(store));

// 404 envelope for everything else
app.use((req, res) => {
  res.status(404).json({
    error: 'not_found',
    message: `${req.method} ${req.originalUrl} has no handler`,
    status: 404,
  });
});

// Final error middleware — wraps anything wrap() forwarded.
// eslint-disable-next-line no-unused-vars
app.use((errObj, req, res, _next) => {
  // A body the JSON parser refused (too large, not JSON) is the caller's
  // error, with the status the parser gave it.
  const status = Number(errObj?.status ?? errObj?.statusCode);
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: 'invalid_input', message: 'Body must be valid JSON within the size limit', status });
    return;
  }
  console.error('[handler error]', errObj);
  res.status(500).json({
    error: 'internal',
    message: errObj instanceof Error ? errObj.message : String(errObj),
    status: 500,
  });
});

const server = app.listen(PORT, () => {
  // The port actually bound: PORT=0 asks the system for a free one.
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  console.log(`\n🌬️  Vanilla Breeze /go/* Express reference`);
  console.log(`    listening on http://localhost:${port}\n`);
  console.log(`    Endpoints:`);
  console.log(`      GET    /go/notify/messages           list notifications`);
  console.log(`      PATCH  /go/notify/messages/:id       mark read/dismissed`);
  console.log(`      POST   /go/notify/subscribe          create subscription`);
  console.log(`      DELETE /go/notify/subscribe/:id      remove subscription`);
  console.log(`      GET    /go/notify/subscribe          list subscriptions`);
  console.log(`      GET    /go/feed                      changelog feed (JSON)`);
  console.log(`      POST   /go/newsletter/subscribe      add to lists`);
  console.log(`      POST   /go/newsletter/unsubscribe    remove from lists`);
  console.log(`      GET    /go/newsletter/preferences    email-keyed preferences`);
  console.log(`      POST   /go/contact                   contact form, to the configured inbox`);
  console.log(`      POST   /go/email                     queue templated email (server code, bearer secret)`);
  if (DEBUG) console.log(`      GET    /go/__debug/state             dump in-memory state (GO_DEBUG is on)`);
  console.log(`\n    Mail:`);
  const mode = deliveryMode();
  const delivery = { send: 'sends through EMAIL_SMTP_URL', record: 'records and does not send (GO_EMAIL_RECORD_ONLY)', none: '' }[mode];
  const noDelivery = 'no delivery: set EMAIL_SMTP_URL, or GO_EMAIL_RECORD_ONLY=1 for development';
  const inbox = contactInbox();
  let contact = `sends to ${inbox}; ${delivery}`;
  if (!inbox) contact = process.env.CONTACT_TO ? 'is closed: CONTACT_TO is not one email address' : 'is closed: set CONTACT_TO to open it';
  else if (mode === 'none') contact = `is closed: ${noDelivery}`;
  let email = mode === 'none' ? `has the secret, but ${noDelivery}` : `needs the GO_EMAIL_SECRET bearer token; ${delivery}`;
  if (!serverSecret()) {
    email = process.env.GO_EMAIL_SECRET
      ? `is closed: GO_EMAIL_SECRET is shorter than ${MIN_SECRET_LENGTH} characters`
      : 'is closed: set GO_EMAIL_SECRET to open it';
  }
  console.log(`      /go/contact ${contact}`);
  console.log(`      /go/email ${email}`);
  console.log(`\n    Wire up:`);
  console.log(`      VBService.configure({ baseUrl: 'http://localhost:${port}/go' });\n`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log(`\nReceived ${sig}, shutting down.`);
    server.close(() => process.exit(0));
  });
}
