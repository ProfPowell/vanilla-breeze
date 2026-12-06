/**
 * RFC 9457 problem details: the error format of the form endpoints.
 *
 * The problems here have no type of their own, so `type` is `about:blank`
 * and `title` is the HTTP status phrase, as the RFC asks (section 4.2.1).
 * What went wrong goes in `detail`. Field errors go in `errors`, one
 * `{ detail, pointer }` per field, where `pointer` is a JSON Pointer
 * fragment naming the field (`#/email`).
 */

const STATUS_PHRASE = {
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
};

/**
 * @param {number} status
 * @param {{
 *   detail?: string,
 *   errors?: { detail: string, pointer: string }[],
 *   headers?: Record<string, string>,
 * }} [options]
 * @returns {Response} `application/problem+json`
 */
export function problem(status, { detail, errors, headers = {} } = {}) {
  /** @type {Record<string, unknown>} */
  const body = { type: 'about:blank', title: STATUS_PHRASE[status] ?? 'Error', status };
  if (detail !== undefined) body.detail = detail;
  if (errors !== undefined) body.errors = errors;
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  });
}
