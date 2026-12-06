/**
 * Shared helpers — error envelope, id generator, async route wrapper, and
 * the bridge to the form helpers, which are written on the Fetch API.
 */

import { randomUUID } from 'node:crypto';

/** Standard error envelope per /docs/extensibility/service-contracts/. */
export function err(res, status, code, message) {
  res.status(status).json({ error: code, message, status });
}

export function newId(prefix) {
  return `${prefix}_${randomUUID().slice(0, 8)}`;
}

/**
 * Wrap an async handler so thrown errors land in the Express error
 * middleware instead of crashing the process.
 */
export function wrap(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

/**
 * An Express request as a Fetch API `Request`, for the helpers of form.js
 * (readForm, seeOther, invalid, refuse), which run unchanged in a Worker.
 *
 * The body is the Buffer a raw body parser left in `req.body`:
 * `express.raw({ type: () => true, limit })` reads any content type as
 * bytes and keeps Express's own handling of the size limit and of
 * compressed bodies. Before that parser has run, the Request has no body,
 * which is all the checks that come first need.
 *
 * @param {import('express').Request} req
 * @returns {Request}
 */
export function toRequest(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) headers.append(name, item);
    }
  }
  // The parser has taken the body apart already: its length and encoding
  // no longer describe what is passed on.
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.delete('transfer-encoding');
  const body = Buffer.isBuffer(req.body) && !['GET', 'HEAD'].includes(req.method) ? req.body : undefined;
  return new Request(`${req.protocol}://${req.get('host') ?? 'localhost'}${req.originalUrl}`, { method: req.method, headers, body });
}

/**
 * Write a Fetch API `Response` as the answer.
 * @param {import('express').Response} res
 * @param {Response} response
 */
export async function sendResponse(res, response) {
  res.status(response.status);
  response.headers.forEach((value, name) => res.setHeader(name, value));
  const body = Buffer.from(await response.arrayBuffer());
  res.end(body.length ? body : undefined);
}
