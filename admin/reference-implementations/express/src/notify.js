/**
 * /go/notify/* — notification delivery and subscriptions.
 *
 * The two lists (GET) are for every origin. The three routes that change
 * something (PATCH a message, POST and DELETE a subscription) are first
 * party: a request from another site is refused unless its origin is
 * listed in GO_ALLOWED_ORIGINS, and their answers name that origin or none
 * (form submission contract, server rule 2).
 *
 * Mount this before the app's own JSON parser and before any wildcard CORS
 * middleware: each route here sets its own.
 */

import express, { Router } from 'express';
import cors from 'cors';
import { err, newId, wrap } from './shared.js';
import { guard, preflight } from './guard.js';

/** The lists anyone may read. */
const open = cors({ origin: '*', methods: ['GET', 'OPTIONS'] });
const json = express.json({ limit: '64kb' });

/** The cross-site check for a route that changes something. Nothing is read before it. */
function firstParty(req, res, next) {
  const access = guard(req);
  if (!access.allowed) return err(res, 403, 'forbidden', 'Requests from another site are not accepted.');
  res.set(access.cors);
  next();
}

export function notifyRouter(store) {
  const r = Router();

  // GET /go/notify/messages
  r.options('/messages', open);
  r.get('/messages', open, wrap(async (req, res) => {
    const { since, type, unread, limit } = req.query;
    const all = store.listMessages();
    let items = all.filter(m => !m.dismissed);
    if (since) {
      const cutoff = Date.parse(String(since));
      if (!Number.isNaN(cutoff)) items = items.filter(m => Date.parse(m.date) > cutoff);
    }
    if (type) items = items.filter(m => m.type === type);
    if (String(unread) === 'true') items = items.filter(m => !m.read);
    const cap = Math.max(1, Math.min(500, Number(limit ?? 50)));
    const total = all.filter(m => !m.dismissed).length;
    const unreadCount = all.filter(m => !m.dismissed && !m.read).length;
    res.json({ items: items.slice(0, cap), total, unread: unreadCount });
  }));

  // PATCH /go/notify/messages/:id
  r.options('/messages/:id', (req, res) => preflight(req, res, 'PATCH, OPTIONS'));
  r.patch('/messages/:id', firstParty, json, wrap(async (req, res) => {
    const msg = store.getMessage(req.params.id);
    if (!msg) return err(res, 404, 'not_found', `Notification ${req.params.id} not found`);
    if (typeof req.body?.read === 'boolean') msg.read = req.body.read;
    if (typeof req.body?.dismissed === 'boolean') msg.dismissed = req.body.dismissed;
    store.putMessage(msg);
    res.json({ id: msg.id, read: msg.read, dismissed: msg.dismissed });
  }));

  // POST /go/notify/subscribe. The path also holds the list, which is for
  // every origin: a preflight is answered by the method it asks about.
  r.options('/subscribe', (req, res) => preflight(req, res, 'GET, POST, OPTIONS', 'GET'));
  r.post('/subscribe', firstParty, json, wrap(async (req, res) => {
    if (!req.body?.url || !req.body?.type) {
      return err(res, 400, 'invalid_input', 'url and type are required');
    }
    const id = newId('sub');
    const sub = {
      id,
      url: req.body.url,
      type: req.body.type,
      notify: Array.isArray(req.body.notify) ? req.body.notify : ['panel'],
      email: typeof req.body.email === 'string' ? req.body.email : null,
      createdAt: new Date().toISOString(),
    };
    store.putSubscription(sub);
    res.status(201).json({ id, status: 'active' });
  }));

  // DELETE /go/notify/subscribe/:id
  r.options('/subscribe/:id', (req, res) => preflight(req, res, 'DELETE, OPTIONS'));
  r.delete('/subscribe/:id', firstParty, wrap(async (req, res) => {
    const removed = store.deleteSubscription(req.params.id);
    if (!removed) return err(res, 404, 'not_found', `Subscription ${req.params.id} not found`);
    res.json({ status: 'removed' });
  }));

  // GET /go/notify/subscribe. The list is for every origin, so it holds
  // what the contract shows and no more: the address given with a
  // subscription stays in the store, for whoever sends the mail.
  r.get('/subscribe', open, wrap(async (_req, res) => {
    res.json({ subscriptions: store.listSubscriptions().map(({ id, url, type, notify, createdAt }) => ({ id, url, type, notify, createdAt })) });
  }));

  return r;
}
