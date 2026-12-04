/**
 * RFC 9457 problem details: the error format of the form endpoints.
 *
 * Field errors go in `errors`, one `{ detail, pointer }` per field, where
 * `pointer` is a JSON Pointer fragment naming the field (`#/email`).
 */

/**
 * @param {number} status
 * @param {string} title - Short summary of the problem, the same for every occurrence
 * @param {{
 *   detail?: string,
 *   errors?: { detail: string, pointer: string }[],
 *   headers?: Record<string, string>,
 * }} [options]
 * @returns {Response} `application/problem+json`
 */
export function problem(status, title, { detail, errors, headers = {} } = {}) {
  /** @type {Record<string, unknown>} */
  const body = { type: 'about:blank', title, status };
  if (detail !== undefined) body.detail = detail;
  if (errors !== undefined) body.errors = errors;
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  });
}
