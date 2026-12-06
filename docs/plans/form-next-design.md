# Form Next: exploration and design

The contract in force is `admin/specs/form-submission-v1.md`. Where the two differ, that document is right.

Written and reviewed on 2 December 2026. The ten decisions in section 10 are made, and Thomas's notes are kept there under each one. Source idea: [form-extension-idea.md](./form-extension-idea.md).

Reviewed for this document: Vanilla Breeze `work/next` at `45754174a` (0.7.4), html-star 0.5.0 (`~/src/html-star` at `5477aa3`), and the state of the web platform in December 2026.

Tracked in beads: `to4b9` (the decisions and plan), `xbxgf` (coordinator defects), `u2350` (draft autosave), `i07ae` (mask), `ctagb` (documentation), `rxwfy` (the `/go/email` exposure, priority 1), `64nyu` (the html-star step).

Section 1 is the whole answer. Sections 2 and 3 are the evidence, sections 4 to 7 the design, sections 8 to 10 where the work goes, in what order, and what was decided.

Changed in the review: ground rules 7 and 8; defects V12 and V13; the interim rule at the end of section 4.2; header-only fields in section 5.3 and the opt-in header in section 5.5; the limits paragraph in section 5.5; first-party scope and the `/go/email` finding in section 7; the order in section 9; and the outcomes in section 10.

Three labels say how a claim was established:

- **measured**: run against the current source of both libraries, in headless Chromium 147 or on the command line (Appendix A)
- **read**: taken from reading the code, not run
- **reported**: from an external source listed in Appendix B

## 1. Summary

Form Next is mostly a contract and integration problem. Very little of it needs a new component.

**What the review found**

1. Vanilla Breeze is strong at the field: `<form-field>`, per-constraint messages, an error summary, group and match rules, conditional sections, a wizard, draft autosave and ten form-associated components. It is thin at the request. The form coordinator (`src/lib/form-coordinator.js`, the script behind `data-validate` and `data-submit`) can send a form with `fetch()` when the form has `data-submit="fetch"`, called fetch mode below. Fetch mode sends GET or POST in the three native encodings, sets no headers, understands one JSON error shape and shows a generic message for everything else. Unsupported values are changed silently: `method="put"` is sent as POST and `enctype="application/json"` as urlencoded (measured).
2. The repository has three separate form senders (the coordinator, the email form utility, the newsletter form utility) and three error shapes. Each sender has its own serialiser, in-flight guard, status markup and English strings.
3. html-star already has `data-method`, `data-headers` and targets, but its form handling loses data: a GET form sends none of its fields, a submit button's name and value are never sent, and a `formaction` button in a POST form sends a bodiless GET (all measured). When a form carries both `data-validate` and an html-star `data-target`, invalid data is sent anyway and valid data is sent twice (measured, in both script orders).
4. The platform has moved toward this idea. `<template for>` patches, in which a response names the parts of the page it updates, are in the HTML Standard and ship in Chrome. PUT, PATCH and DELETE on forms have specification pull requests but no browser. The Navigation API is Baseline. Fetch Metadata makes CSRF tokens optional. QUERY is an RFC. One thing has moved away: the explainer for the partial-update work sets aside "a form or link can target an element" as something the platform need not standardise (all reported).
5. The library's own form endpoints accept JSON only, so its first-party contact and newsletter forms do not work without JavaScript, and `/go/email` sends to whatever recipient the caller supplies (read). The second point is a security matter independent of this design: see section 7.

**What I recommend**

- Write one contract for form submission and implement it once, in the coordinator Vanilla Breeze already ships. The contract covers five of the eight goals: real methods declared by a `_method` field, JSON encoding declared by `enctype`, request headers declared on hidden fields, response handling by HTTP status and content type, and in-page re-rendering of the form itself.
- Keep targets beyond the form out of Vanilla Breeze. That is html-star's job, and html-star's response side should move to `<template for>`, as its own notes already propose. html-star defers to the coordinator for forms. All of the html-star work comes after the Vanilla Breeze work (decision 1).
- Add a small server helper, about 200 lines on the Fetch API `Request` and `Response`, and use it to make the first-party endpoints accept ordinary form posts.
- Treat validation, masking and ease of entry mostly as lint rules, patterns and three runtime changes: submit canonical values through the `formdata` event, make masks forgiving, and resolve messages from the page language.
- Treat types and schema as tooling in `vb-check` (derive a JSON Schema from a form, and check a form against one). At runtime accept any Standard Schema validator the application supplies. Ship no validator in the bundle.

**First steps**: close `/go/email`, then fix the defects found today (section 3.5) before adding any new surface. The defects are small, and several lose or duplicate data.

**Decided** (section 10): Vanilla Breeze builds and sends the request, and html-star follows later. A `_method` field declares the method. Fetch mode adds no identifying header unless a form or a site opts in. Errors use RFC 9457. Fetch mode sends what the browser would send. Masks become forgiving. The first-party endpoints follow the contract, and first party is the default everywhere. Mail is sent only by server code. The documentation gets live demo endpoints.

## 2. Ground rules

The first six come from the idea document and from how the library already works. Rules 7 and 8 came out of the review. Each proposal below is checked against them.

1. **Every feature states what happens without JavaScript.** Where the answer is "nothing", the document says so. A header cannot be sent without script, so nothing essential may depend on one.
2. **HTTP semantics before a custom protocol.** Status codes, `Accept`, `Location`, `Retry-After` and the browser's own `Sec-Fetch-*` headers carry the meaning. A library-specific header is a last resort.
3. **The server decides.** The client coerces and validates to help the user, and the server repeats every check. Nothing the client sends is trusted, including the method, the types and any recipient or price.
4. **One owner per submission.** Exactly one piece of code sends a given form. Everything else composes through events.
5. **Same markup, same request.** With and without script, the same form should produce the same request unless the author asked for an enhancement.
6. **Accessibility and internationalisation are acceptance criteria**, listed in section 6, not follow-up work.
7. **A failure never costs the user their input.** A request that fails, times out or is refused leaves every field, every selected file and any saved draft as it was. Only the server's answer changes what was entered: a re-rendered form, or a 205 after the data is stored.
8. **First party by default.** Cookies, promoted headers and rendered HTML stay within the page's own origin, and an endpoint refuses a request from another site, unless both sides have been configured otherwise. Use by a third party is left for a later design, on purpose (section 7).

## 3. What exists today

### 3.1 The platform


| Capability                                                                                                            | Status in December 2026                                                                                                                                | Label              |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| `SubmitEvent.submitter`, `requestSubmit(submitter)`, `new FormData(form, submitter)`, form-associated custom elements | Baseline; all used in this repository                                                                                                                  | read               |
| The `formdata` event                                                                                                  | Baseline; not used anywhere in `src/`                                                                                                                  | read               |
| `formdata` listeners change what a native submission sends                                                            | Yes: a listener rewrote `(555) 123-4567` to `5551234567` in a native POST                                                                              | measured           |
| `<form method>` values                                                                                                | `get`, `post`, `dialog`. Any other value submits as GET with the fields in the URL                                                                     | measured           |
| PUT, PATCH, DELETE on forms (Triptych proposal 1)                                                                     | Specification pull requests whatwg/fetch#1785 and whatwg/html#11347. No browser. The project says it is planning the Chromium implementation           | reported           |
| `<button action method>` (Triptych proposal 2)                                                                        | whatwg/html#12330, opened April 2026, closed and reopened in June, contested                                                                           | reported           |
| `target="css selector"` on links and forms (Triptych proposal 3)                                                      | Draft, "not officially launched"                                                                                                                       | reported           |
| `<template for>` with `<?marker>`, `<?start>`, `<?end>`                                                               | In the HTML Standard since 20 August 2026 (whatwg/html#11818). Chrome 150. Mozilla position "positive", WebKit "support". Not shipped outside Chromium | reported           |
| `streamHTML*`, `appendHTML*` and related methods                                                                      | Chrome 157 per the Chrome post. Absent in Chromium 147                                                                                                 | reported, measured |
| Navigation API, including `NavigateEvent.formData`                                                                    | Baseline newly available since January 2026                                                                                                            | reported           |
| `setHTML()` (Sanitizer API)                                                                                           | Firefox 148 and Chromium (present in 147). Not Safari                                                                                                  | reported, measured |
| Invoker commands (`command`, `commandfor`)                                                                            | Baseline newly available since December 2025                                                                                                           | reported           |
| `field-sizing`                                                                                                        | Baseline newly available since June 2026                                                                                                               | reported           |
| Customizable `<select>`                                                                                               | Chrome 135 and Safari 27. Not Firefox                                                                                                                  | reported           |
| `Sec-Fetch-Site`, `-Mode`, `-Dest`                                                                                    | Every browser since 2023. Go 1.25 ships CSRF protection built on them; the Rails 8.2 release notes describe a header-only default for new applications | reported           |
| HTTP QUERY                                                                                                            | RFC 10008, June 2026. Safe and idempotent with a body. Not CORS-safelisted                                                                             | reported           |
| Problem Details                                                                                                       | RFC 9457. Its own example carries field errors as an `errors` array of `detail` and `pointer`                                                          | reported           |
| JSON form encoding                                                                                                    | W3C Note, 2015, "no longer in active maintenance". Nothing at WHATWG                                                                                   | reported           |
| `Idempotency-Key`                                                                                                     | Internet-Draft, version 09, November 2026                                                                                                              | reported           |


Two details matter later. First, the browser already tells the server how a request was made: a native form navigation sends `Sec-Fetch-Mode: navigate` and `Sec-Fetch-Dest: document`, a form targeted at an iframe sends `Sec-Fetch-Dest: iframe`, and a `fetch()` sends `Sec-Fetch-Mode: cors` and `Sec-Fetch-Dest: empty` (measured). Second, `fetch()` rewrites the method after a redirect only in narrow cases: a 303 turns everything into GET, but a 301 or 302 after PUT re-sends the PUT with its body to the new URL, and DELETE stays DELETE (measured).

### 3.2 Vanilla Breeze

What is solid and should not be redesigned:

- `<form-field>` owns validation timing (on leaving the field, then on every edit once an error has shown), resolves messages from `data-message-<validity key>`, wires `aria-describedby` and `aria-invalid`, and exposes `validate()`, `setError()` and `clearError()` (`src/web-components/form-field/logic.js`).
- The coordinator (`src/lib/form-coordinator.js`) runs on `form[data-validate]`: it validates, fills an authored error summary with plural-aware headings, checks `data-match` and checkbox-group limits, honours `formnovalidate`, fires a cancelable `vb:beforesubmit`, then submits in one of three modes (`data-submit="native|event|fetch"`), keeping the submitter's `name`, `value`, `formaction` and `formmethod`.
- Around it: one condition language for `data-show-when` and the wizard, which also disables controls in hidden sections; a wizard with per-step validation and persistence; draft autosave with a privacy filter; OTP and password-strength enhancements; `data-mask` and the gentler `data-accept` character filter; ten form-associated components; CSS built on `:user-invalid`, `field-sizing` and the customizable select.

Against the eight goals:


| Goal                   | Today                                                                                                                                                                                                                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Methods                | Fetch mode sends GET or POST. Every other value becomes POST (`form-coordinator.js:487-488`; measured). No `_method` handling anywhere (read)                                                                                                                                             |
| Encoding               | urlencoded, multipart or `text/plain`. Multipart is the default when no `enctype` is authored, which differs from the native default. `enctype="application/json"` sends urlencoded (measured). JSON exists only in the email and newsletter utilities, each with its own flat serialiser |
| Headers                | None on a form. `VBService.configure({ headers })` covers the JSON client only. The request goes out with `Accept: */*` (measured)                                                                                                                                                        |
| Targets                | None. The result is a success slot or field errors. `<include-file>` loads sanitised fragments by `src` but is not connected to forms, and the sanitiser removes `<form>` and its submission attributes                                                                                   |
| Response handling      | 2xx shows `[data-form-success]`. A non-2xx JSON body with `{ "errors": { name: message } }` sets field errors. Anything else shows one generic message                                                                                                                                    |
| Validation and masking | The strong area; gaps are in section 5.6                                                                                                                                                                                                                                                  |
| Ease of entry          | Documented well (`/docs/mobile/`, the attribute pages) and enforced nowhere: no `vb-check` rule asks for `autocomplete` or `inputmode` (html-validate only checks that a token is a valid one), and `enterkeyhint` is set by no code (read)                                               |
| Types and schema       | Form values are strings throughout. `VBRecord.dataSchema` types component attributes as string, number or boolean. The `api.json` manifests with drift checks are the nearest existing practice                                                                                           |


### 3.3 html-star

html-star 0.5.0 is the request-and-swap layer of the same family: `data-target`, `data-swap`, `data-select`, `data-oob`, `data-method` (any verb), `data-headers` (a JSON object), `data-queue`, history, caching, SSE, and response headers `X-HTMLStar-Redirect`, `-Refresh` and `-Retarget`. Every request carries `X-Requested-With: htmlstar`. Its notes (`declarative-partial-updates.md`, `prototype-declarative-partial-updates.md`) already propose moving the response side to `<template for>`; the prototype is planned and not built.

For forms specifically it is weaker than its attribute list suggests. The body is always `new FormData(form)`, so there is no urlencoded or JSON option and the submitter is not included (`src/request.js:419-425`). Non-GET is the only case that reads the form at all.

### 3.4 The server side in this repository

The only server code is Cloudflare Pages Functions under `functions/`. For forms that means `/go/email` and `/go/newsletter/*`:

- They read the body with `JSON.parse` only (`functions/_lib/go/shared.js:27-36`). There is no urlencoded or multipart path, so a native post cannot reach them. The documented fallback for the email form ("falls back to its native `action`") has no counterpart on the server.
- Every response carries `Access-Control-Allow-Origin: *`, and there is no origin, CSRF, rate or bot check (`shared.js:5-9`).
- Errors use `{ "error", "message", "status" }`, a different shape from the coordinator's `{ "errors": { name: message } }`. A third shape, `{ "error": { "code", "message", "details": [] } }`, is taught by `.claude/skills/validation/SKILL.md`.
- No demo `action` in the repository is answered by anything except three static pages reached by GET. The bot-protection module injects a `_vb_score` field that no server code reads (both read).

### 3.5 Defects found

These are worth fixing whatever is decided about the rest. V = Vanilla Breeze, H = html-star, X = the two together.


|     | Defect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Label                       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| V1  | No in-flight guard in fetch mode: two presses of Enter send two POSTs. `aria-disabled` on the button does not stop a keyboard or scripted submit                                                                                                                                                                                                                                                                                                                                                                                                                                         | measured                    |
| V2  | `method="put"` is sent as POST and `enctype="application/json"` as urlencoded, without a warning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | measured                    |
| V3  | A server error for a control outside `<form-field>`, or for the form as a whole, is dropped. The form shows nothing at all: no field message, no summary, no generic message                                                                                                                                                                                                                                                                                                                                                                                                             | measured                    |
| V4  | A 422 that re-renders the form as HTML, the normal behaviour of a server written for no script, produces "Something went wrong"                                                                                                                                                                                                                                                                                                                                                                                                                                                          | measured                    |
| V5  | A redirect after POST is followed, the fetched page is discarded and the success slot is shown. The user never reaches the page the server sent them to                                                                                                                                                                                                                                                                                                                                                                                                                                  | measured                    |
| V6  | `data-submit` does nothing without `data-validate`, although `/docs/attributes/data-loading/` shows it that way                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | read                        |
| V7  | `data-mask="phone"` turns `+1 555 123 4567`, pasted or autofilled, into `(155) 512-3456` and reports it valid. A 15-digit card number is rejected as incomplete; a 19-digit one is cut to 16                                                                                                                                                                                                                                                                                                                                                                                             | measured                    |
| V8  | The email and newsletter listeners do not look at the coordinator's result. On a form that also has `data-validate` they send regardless of validation                                                                                                                                                                                                                                                                                                                                                                                                                                   | read (same mechanism as X1) |
| V9  | `data-validate` and `data-submit` have no attribute page, no entry in the attribute index and no mention in the generated agent documents, and none of the four form patterns uses them (read). `vb-check` reports `method="put"` only as a generic invalid value, and accepts `data-submit="anything"` and `type="number"` on a postal code (measured)                                                                                                                                                                                                                                  | read, measured              |
| V10 | `<form-field>` adopts authored error text as its fallback message (`logic.js:98-101`), so a server-rendered error would be shown again for later, unrelated failures                                                                                                                                                                                                                                                                                                                                                                                                                     | read                        |
| V11 | The form-associated components disagree on the empty value (`null` or `""`), state restore and validity. `combo-box` saves its label as state but restores by value, and without script it submits the typed text where the upgraded element submits `data-value`                                                                                                                                                                                                                                                                                                                        | read                        |
| V12 | Draft autosave deletes the stored draft on the submit event itself (`autosave-init.js:233`), before the outcome is known. After a 500, after a submission that validation stopped, and while a request hangs, the draft is gone. The text is still in the open page, and a later visit to the page shows an empty field | measured |
| V13 | A fetch-mode form with no authored `[data-form-success]` goes blank on success: every child is hidden, the form has no height, nothing is announced, and focus falls to `<body>` | measured |
| H1  | A GET form sends no fields: `GET /search` instead of `GET /search?q=hello`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | measured                    |
| H2  | The submitter's `name` and `value` are never sent. A `formaction` button in a POST form sends `GET /delete` with no body                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | measured                    |
| H3  | A non-2xx response body is not rendered; the form gets `data-error` and the response is lost                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | measured                    |
| H4  | After POST, 303, GET with `data-push`, the address bar shows the POST URL, not the page that was loaded                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | measured                    |
| X1  | A form with `data-validate` and an html-star `data-target`: the invalid form is posted anyway, and the valid form is posted twice. No page in either repository combines them today                                                                                                                                                                                                                                                                                                                                                                                                      | measured                    |
| X2  | The libraries share attribute names with different meanings: `data-trigger` (effects in VB, request trigger in html-star) and `data-swap` (the content-swap toggle in VB, the swap strategy in html-star). Those two collide only in narrow cases. The state attributes matter more: both libraries write `data-loading`, `data-error` and `data-success`. html-star sets `data-success` on a swap target for two seconds, and Vanilla Breeze's CSS hides every child of `form[data-success]` (`form-field/styles.css:558`), so a form that is a swap target would blank for two seconds | read                        |


## 4. The proposed model

### 4.1 One pipeline, four stages

A submission passes through four stages. Today the coordinator has the first and a rough version of the other three.

1. **Gate.** Validation, `vb:beforesubmit` (bot check, confirmation), and an in-flight guard: while `data-submitting` is set, further submit events on that form are cancelled.
2. **Request.** Method, URL, body encoding, headers and `Accept`, built from the form and the submitter by the rules in section 5.
3. **Outcome.** The response is classified by status and content type: redirect, content, success, invalid, denied, busy, failure (section 5.5).
4. **Render.** Field errors and summary, replacement of the form, the success slot, navigation, or a form-level message.

`data-submit` keeps its three values and gains nothing new: `native` lets the browser do stages 2 to 4, `fetch` lets the coordinator do them, `event` hands them to the application. `data-submit` on its own enables the gate with the browser's own validation interface, which fixes V6.

The coordinator keeps the `submit` event as its entry point. The Navigation API can also intercept a form submission and is now Baseline, but it adds nothing these stages need. It matters to html-star, which already uses it for history.

Three events are the extension points, one per boundary:


| Event                      | When                                                   | Detail                                                          | Cancelling it                                              |
| -------------------------- | ------------------------------------------------------ | --------------------------------------------------------------- | ---------------------------------------------------------- |
| `vb:beforesubmit` (exists) | After validation                                       | `{ form, submitter }`                                           | Stops the submission                                       |
| `vb:request` (new)         | The `Request` is built                                 | `{ form, submitter, request }`; a handler may replace `request` | Stops the submission                                       |
| `vb:response` (new)        | The submission has settled, with or without a response | `{ form, submitter, request, response, outcome, text, data }`   | Means "I rendered this": the coordinator does no rendering |


`vb:request` is how an application adds a header that must not be in markup, such as a bearer token held in memory. `vb:response` is how html-star, or any other renderer, takes over the page update.

Two details of `vb:response` matter to anyone building on it. A response body can be read only once, so the coordinator reads it and passes it on: `text` is the body as text, and `data` is the parsed JSON when the content type is JSON. And the event fires for every submission that was sent, including one that failed or timed out, where `response` is `null` and `outcome` is `failure`. The coordinator clears `data-submitting` and re-enables the submit control before it dispatches the event, whether or not a handler then cancels it.

### 4.2 Who owns what


| Concern                                                        | Owner                                                                       |
| -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Field validation, messages, ARIA                               | `<form-field>` (unchanged)                                                  |
| Gate, request, outcome, and rendering **into the form itself** | The coordinator in Vanilla Breeze                                           |
| Rendering anywhere else on the page, history, transitions      | html-star, through `vb:response`; or the platform, through `<template for>` |
| Links, navigation, non-form triggers                           | html-star (unchanged)                                                       |
| Reading the request and answering it                           | The server helper (section 8)                                               |


The rule for authors is one sentence: a form's submission belongs to Vanilla Breeze, and everything a response does outside that form belongs to html-star.

With both libraries on a page, the form's own attributes decide who does what:


| The form has                                      | Validates       | Sends                                                   | Renders                        |
| ------------------------------------------------- | --------------- | ------------------------------------------------------- | ------------------------------ |
| no coordinator attribute, and an html-star target | the browser     | html-star                                               | html-star                      |
| `data-validate` only, and an html-star target     | the coordinator | html-star, on the submit event the coordinator releases | html-star                      |
| `data-submit="fetch"`, and an html-star target    | the coordinator | the coordinator                                         | html-star, from `vb:response`  |
| `data-submit="fetch"`, no html-star target        | the coordinator | the coordinator                                         | the coordinator, into the form |


html-star never has to detect the other library. Two event rules produce the whole table. Its submit handling moves to one delegated listener on the document, which runs after the form's own listeners and ignores an event that is already `defaultPrevented`; that alone fixes X1 and makes html-star coexist with any validation library. And it listens for `vb:response`: when one of its targets resolves for that form, it renders the response and cancels the event.

The request features in section 5 (real methods, JSON, promoted headers) belong to fetch mode. In the first two rows html-star sends what a browser would send, with H1 to H4 fixed, and the server's `_method` override does the rest.

When the coordinator sends, html-star's rendering attributes on the form still apply: `data-target`, `data-swap`, `data-select`, `data-oob`, `data-push` and transitions. Its request attributes do not, because the form contract has an equivalent for each: `_method` for `data-method`, `data-header` fields for `data-headers`, the in-flight guard for `data-queue`, and `vb:beforesubmit` for `data-confirm`. html-star adds its own request header in a `vb:request` listener, so a server that varies its response on that header keeps working.

**Until html-star changes.** The work is ordered Vanilla Breeze first (decision 1), so for a while the last row of the table is the only one the coordinator can deliver alone. Rows two and three depend on html-star's two event rules. Until those exist a form belongs to one library: a form that html-star submits carries neither `data-validate` nor `data-submit`, and the documentation says so. Vanilla Breeze could make the pair safe without html-star, because a submit listener registered in the capture phase on the form runs before html-star's and can stop it (measured). I do not recommend that. It hides the cancelled event from every other listener on the page, and the proper change in html-star is small.

### 4.3 The authoring vocabulary

This follows the order of preference in the idea document: existing elements and attributes first, then `data-*` attributes. For submission, almost everything is expressed with attributes HTML already has: three attributes are new, and no element or component is. Sections 5.6 and 5.7 propose a few more attributes for validation and entry.


| To say                                              | Write                                                                | New?                      |
| --------------------------------------------------- | -------------------------------------------------------------------- | ------------------------- |
| Send with fetch and handle the response in the page | `data-submit="fetch"` on the form                                    | exists                    |
| Use PUT, PATCH or DELETE                            | a control or the clicked button named `_method`                      | convention                |
| Send JSON                                           | `enctype="application/json"` (or `formenctype` on a button)          | HTML attribute, new value |
| Nest and repeat values                              | `name="customer[email]"`, `name="tags[]"`                            | convention                |
| Send a value as a number or boolean                 | the control's `type`; `data-value-type` where the type cannot say it | one new attribute         |
| Send a value as a request header                    | `data-header="Header-Name"` on the control                           | one new attribute         |
| Say what response is wanted                         | `data-response` on the form: `html`, `json` or `none`                | one new attribute         |
| Let the response replace the form                   | give the form an `id`                                                | exists                    |
| Update other parts of the page                      | html-star `data-target`, or `<template for>` in the response         | exists elsewhere          |


### 4.4 The server contract in five rules

1. Accept the same data as urlencoded, multipart or JSON, and treat `POST` with `_method=put` as `PUT`.
2. Reject unsafe requests from other sites by checking `Sec-Fetch-Site`, falling back to `Origin`.
3. After a successful write, answer `303 See Other`.
4. When the data is invalid, answer `422`: either the page re-rendered with the errors, or problem JSON, according to `Accept`.
5. Never trust a method, a type or a value because the client sent it.

A server that follows these works with a native form, with fetch mode and with html-star. Its handlers need not know which one is calling; the helper makes the one distinction that is needed, in rule 3.

Rule 2 in detail, following Go's implementation (reported): a safe method passes. An unsafe request passes when `Sec-Fetch-Site` is `same-origin` or `none`, and is refused when it is `same-site` or `cross-site` unless its origin is on a configured list. When the header is absent, the host in `Origin` is compared with `Host`. When both are absent the request is taken not to come from a browser, and passes.

Rule 3 has one refinement, explained in section 5.5: for a request made with `fetch()` the helper answers with a 2xx that carries `Location`, because a fetch client cannot see a redirect without following it.

A static site needs a word here, because a function behind static pages has no template to re-render. For a navigation it answers an invalid post with a small generated page that lists the errors and links back, and the browser restores the fields when the user goes back. It answers a valid one with a 303 to a page named in its own configuration, never by a field in the request. For fetch it answers with problem JSON. The helper provides both.

## 5. The eight goals

### 5.1 Methods

**Proposal.** The method is declared by a field named `_method`, the override convention Rails, Laravel, Symfony and Hono already implement. With script, the coordinator sends the real method.

```html
<!-- One method for the whole form -->
<form id="article" action="/articles/42" method="post" data-submit="fetch">
  <input type="hidden" name="_method" value="put">
  …
  <button>Save</button>
</form>

<!-- The clicked button chooses -->
<form id="article" action="/articles/42" method="post" data-submit="fetch">
  …
  <button>Publish</button>
  <button name="_method" value="patch" formaction="/articles/42/draft">Save draft</button>
  <button name="_method" value="delete" formnovalidate>Delete</button>
</form>
```

Rules:

1. The native method is the one the browser would use: the submitter's `formmethod` if it has one, otherwise the form's `method`, otherwise `get`. `_method` is honoured only when the native method is `post`, the same condition servers apply. Fetch mode today treats a missing `method` as POST (`form-coordinator.js:487`); under ground rule 5 it should be GET, as in the browser.
2. A form declares its method one way: a hidden field, or named buttons, never both. Entries reach the server in tree order (measured: `_method=put&_method=delete`, with the hidden field first in the markup), so a server cannot tell which entry came from the clicked button. `vb-check` already reports the mix as a duplicate control name (measured). If both are present at runtime the coordinator uses the submitter's value and logs an error.
3. The allowed values are `put`, `patch` and `delete`. Any other value is an authoring error: nothing is sent, the form-level error region is shown, and the console names the element. This replaces the silent change in V2.
4. The `_method` entry is removed from what is sent.
5. PUT and PATCH carry the body as POST would. DELETE carries no body: its remaining entries go in the query string, as for GET. This matches the Triptych proposal, so the behaviour will not change if browsers implement it.
6. `method="put"` written directly on the form is accepted when script runs. `vb-check` reports it as an error, with the `_method` form as the fix, until browsers implement it: without script it is a GET with the fields in the URL (measured).

**Without JavaScript.** A POST carrying `_method`. The server's override handles it.

**Server.** Rules 1 and 3 of the contract. Never a 301 or 302 after a write: `fetch()` repeats a PUT, with its body, against the redirect target (measured).

**Consequences.** An action is always a form, including a one-button delete form in a table row, so no "button action" mechanism is needed. A destructive action that needs confirmation uses a `<dialog>` opened with `commandfor`, which is now Baseline, with the delete form inside it. `vb:beforesubmit` remains the hook for scripted confirmation.

**Not now.** QUERY would suit search forms with large criteria, but servers, frameworks and caches barely support it yet. It can be added later as an opt-in on GET forms without changing anything above.

### 5.2 Encoding

**Proposal.** `enctype="application/json"` on the form, or `formenctype` on a button, as in the W3C note. Field names give the structure; control types give the value types.

```html
<form id="order" action="/orders" method="post" enctype="application/json" data-submit="fetch">
  <input name="customer[email]" type="email" required>
  <input name="items[0][sku]" value="A-100">
  <input name="items[0][qty]" type="number" value="2">
  <input name="gift" type="checkbox">
  <select name="tags[]" multiple>…</select>
  <button>Place order</button>
</form>
```

```json
{ "customer": { "email": "a@example.com" },
  "items": [{ "sku": "A-100", "qty": 2 }],
  "gift": false,
  "tags": [] }
```

Names follow the note: `a[b]` is an object key, `a[0]` an array index, and a trailing `a[]` appends. A malformed path is used whole as a literal key. Bracket names are also what PHP, Rails and Express (with its extended parser) read natively, so the urlencoded fallback produces the same structure on most servers.

Values go beyond the note, which defines no type table:


| Control                                                                                 | JSON value                                                                                                      |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Text-like inputs, `textarea`, `hidden`, date and time inputs                            | string; date and time inputs keep their ISO form                                                                |
| `type="number"`, `type="range"`                                                         | number; `null` when empty                                                                                       |
| A single checkbox with no `value` attribute                                             | `true` or `false`; unchecked is sent as `false`                                                                 |
| A single checkbox with a `value` attribute                                              | that value when checked; the key is left out when not, as in form data                                          |
| Two or more checkboxes sharing a name, or a name ending `[]`                            | array of the checked values, possibly empty                                                                     |
| Radio group                                                                             | the checked value; `null` when none is checked                                                                  |
| `select`                                                                                | string; `select[multiple]` is always an array                                                                   |
| Form-associated custom element                                                          | the string entries it set: one entry is a string, several are an array, none leaves the key out                 |
| Any control with `data-value-type` (`string`, `number`, `integer`, `boolean` or `json`) | coerced as stated; this is for a text field with `inputmode="numeric"` that holds a number, or a custom element |


Two rules keep the shape stable. An array is decided by the controls present in the form and never by how many values happen to be submitted, so a group with one box checked is still an array. And a form with a file selected is sent as multipart whatever `enctype` says, because JSON cannot carry a file sensibly; the server helper builds the same object from either encoding.

Three edge cases, decided here so two implementations agree:

- Several controls that share a plain name and are neither checkboxes nor radios, such as two text inputs named `phone`, give an array in tree order, as in the note.
- A hidden input paired with a checkbox of the same name, the Rails idiom for sending a value when the box is unchecked, gives the checkbox's value when it is checked and the hidden value otherwise.
- A value that cannot be coerced, such as `abc` under `data-value-type="number"`, makes the control invalid, so the gate stops the submission. If validation was skipped with `formnovalidate`, the text is sent as a string and the server decides.

`data-type` is already taken on inputs (`data-type="otp"`), which is why the hint has a different name.

**Without JavaScript.** The browser ignores the unknown `enctype` and sends urlencoded with the same names (the note specifies this fallback too). The server receives the same structure with string values and applies its own schema. If an endpoint accepts only JSON, the form does not work without script, and the documentation should say so plainly.

**Server.** Rule 1. Booleans need care: an unchecked box is absent from a native post and `false` in JSON, so the server treats "absent" as `false` for the fields its schema marks as boolean.

**Internal use.** The email and newsletter utilities would use this serialiser in place of their own, which removes two of the three senders.

**One change to existing behaviour.** Fetch mode should default to what the browser would send, urlencoded unless `enctype="multipart/form-data"` is authored, in line with rule 5 of section 2. A new `vb-check` rule reports a file input in a form without the multipart `enctype`, which is the bug the current multipart default was working around.

### 5.3 Headers

**Proposal.** A header is a hidden field that is promoted when script is running.

```html
<input type="hidden" name="csrf_token" value="…" data-header="X-CSRF-Token">
<input type="hidden" name="version" value="&quot;33a64df5&quot;" data-header="If-Match">
```

Rules:

1. A control with `data-header` has its value sent as that request header and is left out of the body.
2. Promotion happens only for same-origin requests. A cross-origin request keeps the value in the body and gets no custom header.
3. A name the browser forbids, or one that is not a valid header name, is an authoring error handled like an unknown `_method`: nothing is sent.
4. Headers that must not appear in markup are added in a `vb:request` listener.
5. A `data-header` control with no `name` is a header and nothing else. The browser leaves a control without a name out of a native submission (measured: the request was `GET /echo?q=hello`), so without script nothing is sent for it. That suits a header that describes the request and carries no data, such as the opt-in `X-Requested-With` in section 5.5. It is wrong for anything the server needs. `vb-check` accepts such a field today (measured).

**Without JavaScript.** The value travels in the body. The server reads the header if present and the field otherwise. This is the only shape that satisfies ground rule 1: there is a body field behind every header that carries data. The header-only control in rule 5 is the one exception, and it is deliberate.

**What this covers.** A CSRF token for a framework that expects a header for JSON requests (Django, for example); `If-Match` for optimistic concurrency on an edit form, answered with 412 when someone else saved first; `Idempotency-Key` from a server-rendered value, so a repeated submission can be recognised with or without script.

**CSRF.** New back ends need no token. A check of `Sec-Fetch-Site` on unsafe methods, with `Origin` as the fallback, protects native forms and fetch equally: both send `Sec-Fetch-Site: same-origin` (measured). The server helper implements it. Tokens stay supported for existing back ends through the hidden field they already render.

**Sanitiser.** `sanitize-html.js` keeps `data-*` attributes in every profile. In its untrusted profile it prefixes control names, which stops an injected control from being read as `_method`, but a control injected inside a form is still one of that form's elements, and `data-header`, `data-value-type` and `data-normalize` on it would be honoured. That profile must strip them. The fragment profile used by `<include-file>` keeps names and attributes on purpose, because its content is the author's own.

### 5.4 Targets

There are two ways to say where a response goes. The form can name a target, as htmx, html-star and the Triptych draft do. Or the response can name its own targets, which is what `<template for>` does and what the HTML Standard now contains. The second is where the platform is heading. The explainer for that work calls the first "a really nice concept" and then sets it aside as "a development-time concept that the web platform does not need to be opinionated about", which leaves it to libraries.

**Proposal for Vanilla Breeze: the form re-renders itself, and nothing else.** In fetch mode an HTML response is applied by the first rule that fits:

1. The response, whatever its status, contains an element with the form's `id`: that element replaces the form. This works when the server returns the whole page, so a server written for no script needs no change. It is the common case: the same page re-rendered with errors.
2. The response is a 2xx without the form: its content replaces the form. For a fragment that is the whole body. For a full page it is the content of `<main>`, or of `<body>` when there is no `<main>`. This suits a confirmation.
3. The response is not a 2xx and does not contain the form, as with a proxy's error page or a login page: nothing is rendered. The status decides the outcome (section 5.5), and the form keeps what the user entered.

Nothing here renders a whole document in place. That would need a page lifecycle: when a document is rewritten in the same window, its module scripts do not run again and an observer attached to the old body sees nothing in the new one (measured). That lifecycle is what html-star has and the coordinator should not grow.

Trust is stated once: these rules apply only when the final response comes from the page's own origin. The HTML is then the application's own, so it is inserted without the sanitiser, which would remove the form, and scripts in it are not run. A cross-origin `action` never has its HTML rendered; its outcome is read from the status and from JSON.

After a replacement:

- Focus moves to the visible error summary; failing that, to the first control with `aria-invalid="true"`; failing that, to an element with `autofocus`; failing that, to the first heading or status region, made focusable.
- The replacement is announced through that focus move or an existing live region, never both.
- A file input that had files selected keeps them: the files are assigned to the input of the same name in the new form (measured: `b.files = a.files` works). A full page reload loses them, so the enhanced form is easier to use than the plain one here.
- The new form is enhanced by the observers that already watch for added forms.

A server-rendered error uses the same markup the client produces: `data-invalid` on the `<form-field>`, `aria-invalid="true"` and `aria-describedby` on the control, text in `<output class="error">`, and the `[data-form-summary]` section filled and not hidden. `<form-field>` needs one change to accept this (V10): a way to tell a server-supplied message from an authored fallback.

**What this does not cover.** A search or filter form is the obvious case: its results sit outside the form, and the address should change so the result can be shared and the Back button works. Such a form is best left as a native GET, which is cheap and cacheable, or given to html-star. Putting the results inside the `<form>` element is valid HTML and would work with rule 1, but the address would not change.

**Targets beyond the form** stay in html-star, with `data-target` and its relatives, driven by `vb:response`. There are two reasons not to add a target attribute to Vanilla Breeze. It would be a second swap engine in the same family. And the Triptych spelling, `target="#id"`, is not safe to adopt in markup today: the proposal does not address existing behaviour, in which a browser treats the value as a window name, so without script such a form would open a new tab.

**`<template for>`.** A response may carry patches for other parts of the page: `<template for="cart-count">…</template>` matched to `<?marker name="cart-count">` in the document. In browsers with the streaming methods the response can be handed to the platform. In others the markers are ordinary comment nodes whose text is `?marker name="…"`, `?start name="…"` and `?end` (measured), which is what makes a fallback possible. The prototype html-star has already planned is the right place to learn the real constraints, notably that a patch reaches only markers under a common ancestor. Vanilla Breeze should wait for that result.

**Without JavaScript.** A full page load. One real alternative exists and is worth a pattern page: a form with `target="frame-name"` and an `<iframe name="frame-name">` is a partial update with no script, and the server can recognise it by `Sec-Fetch-Dest: iframe` (measured) and return a page without site chrome.

### 5.5 Responses

**Request side.** Fetch mode sends an explicit `Accept` in place of today's `*/*`:


| `data-response`  | `Accept`                                                            | Use                                      |
| ---------------- | ------------------------------------------------------------------- | ---------------------------------------- |
| `html` (default) | `text/html, application/problem+json;q=0.9, application/json;q=0.8` | A server that renders pages              |
| `json`           | `application/json, application/problem+json`                        | A JSON API; the data is on `vb:response` |
| `none`           | as `json`, plus `Prefer: return=minimal`                            | Fire and acknowledge; expects 204        |


No library-specific header is added by default (decision 3). A server that wants to return a smaller body for an in-page request can already tell: `Sec-Fetch-Dest` is `empty` for fetch and `document` for a navigation. If it varies the body on that, it sends `Vary: Sec-Fetch-Dest`. Since the form finds itself by `id` in a full page, a server need not vary anything at all.

A back end that already tests for `X-Requested-With: XMLHttpRequest`, as Rails, Laravel, Symfony and Express do, opts in. No new attribute is needed. One form does it with a header-only field (section 5.3, rule 5):

```html
<input type="hidden" data-header="X-Requested-With" value="XMLHttpRequest">
```

A whole site does it with one listener:

```js
document.addEventListener('vb:request', (event) => {
  const { request } = event.detail;
  if (new URL(request.url).origin === location.origin) {
    request.headers.set('X-Requested-With', 'XMLHttpRequest');
  }
});
```

Either way the header is sent only when script sends the request, so it never claims a script request that did not happen. It stays on the page's own origin, where it costs nothing; on a cross-origin request a custom header would trigger a CORS preflight.

**Response side.** The outcome is read from the status and the content type. The rows are tried in order.


| Response                                                                                                     | Outcome    | Default action                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The request failed or timed out                                                                              | `failure`  | Form-level message; the entered data is kept                                                                                                                              |
| Fetch followed a redirect (`response.redirected`); or, with `data-response="html"`, a 2xx carries `Location` | `redirect` | Navigate to that URL. Fixes V5                                                                                                                                            |
| HTML that contains the form, at any status; or any other 2xx HTML                                            | `content`  | Replace the form (section 5.4). Fixes V4                                                                                                                                  |
| Any other 2xx: 204, 205, JSON, or another type                                                               | `success`  | Show and focus `[data-form-success]`. When no success element is authored, a status message is generated, as for errors (V13). A 205 Reset Content also clears the form: a server sends it only after it has stored the data, to make the form ready for another entry. JSON is in `detail.data`                                    |
| 400, 409, 412, 422, 428 with JSON                                                                            | `invalid`  | Each message goes to its field and to the summary. A message with no matching field, and the top-level `detail` or `title`, goes to the form-level error region. Fixes V3 |
| 401, 403                                                                                                     | `denied`   | Form-level message                                                                                                                                                        |
| 429, or 503 with `Retry-After`                                                                               | `busy`     | Form-level message; the submit control is re-enabled after the stated delay, or at once when none is given                                                                |
| Anything else, including 413 and 5xx                                                                         | `failure`  | Form-level message, naming the size limit for a 413 when the server gives one; the entered data is kept                                                                   |


A proxy's HTML error page, or a login page returned with 401, does not contain the form and is not a 2xx, so it is never rendered over the user's data: it falls through to the `denied`, `busy` or `failure` row.

**Amendment from the step 2 review (2026-12-04): the `redirect` row is too broad as written.** `response.redirected` says only that a redirect was followed. It does not say that the response it led to is a success: a 307 can re-send the post to an endpoint that answers 422, and a 303 can lead to a page that answers 500. Taken as written, the row would navigate away from the user's data in both cases. Step 2 ships the narrower rule, and step 3 should keep it:

- The `redirect` row applies only when the redirected response is a 2xx HTML page. A redirected response with any other status or type falls through to the rows below, exactly like a response that was not redirected.
- For a redirected response, `content` should be tried before `redirect`. A server that answers an invalid post by redirecting back to the form returns HTML that contains the form. Rendering it in place costs one request and keeps one-time messages; navigating to it costs a second request and loses them. Step 2 has no `content` outcome, so it navigates in that case, but does not mark the form accepted, so a saved draft survives the reload.
- If the browser never leaves after a redirect (the user stays on a "leave this page?" prompt, or stops the load), the form is given back after ten seconds and shows the success in place.
- A redirect to another origin is followed by `fetch()` only if that origin allows the request. When it does not, the outcome is `failure` although the server accepted the post. The documentation tells authors to submit natively for a flow that ends on another site. Step 3 could do better for same-origin posts with the 2xx-with-`Location` extension, which is not followed by `fetch()` at all.

**Redirects are the one place where HTTP alone is not enough.** `fetch()` cannot report a redirect without following it. By the time the coordinator sees `response.redirected`, the target page has already been requested once, and navigating to `response.url` requests it again. For a static page that is harmless. For a server that shows a one-time flash message after a redirect, the first request consumes the message and the user never sees it. Three things address this, and they stack:

- The default stays "navigate". Servers that redirect after a write work unchanged, apart from that flash message.
- The server helper's `seeOther()` answers a navigation with 303 and a `fetch()` with a 2xx that carries `Location`, which the coordinator follows with a single request. `Location` on a 201 is standard; on a 200 or 204 it is an extension, and the only one this design asks of a server.
- With html-star on the page, the document already fetched is rendered and nothing is requested twice.

**Error format.** The reader accepts what servers already send:

- RFC 9457 problem JSON with an `errors` array of `{ "detail", "pointer" }`, the form the RFC's own example uses.
- A map of field name to a message or a list of messages. This is the coordinator's current shape and what Laravel and ASP.NET return by default.

A key is matched to a field after both are reduced to a path, without regard to case, so `customer[email]`, `customer.email`, `Customer.Email` and the pointer `#/customer/email` all name the same field. Laravel and ASP.NET send the dotted forms.

The documentation should recommend the first shape, since it is a standard and carries form-level detail. It replaces the coordinator's one-sentence contract and the third shape in the validation skill. The `/go/*` envelope can stay for errors that are not about fields.

**State on the form.** `data-submitting`, `data-success`, and `data-error` holding the outcome's name: `invalid`, `denied`, `busy` or `failure`. Today the attribute is empty for field errors and `network` for everything else, so two values are renamed.

**Limits.** No time limit exists today (read). A reasonable default is 30 seconds for a request without files and none for one with files, set with `data-timeout` in milliseconds, the unit `data-loading-timeout` already uses; `0` means no limit. When the limit passes, the request is abandoned and the outcome is `failure`. Nothing the user entered is cleared or reset (ground rule 7): the fields, the selected files and the saved draft stay as they were, and the submit control works again. The message has to be honest about what is known. The client cannot tell whether the server acted on a request it stopped waiting for, so the message says that no answer arrived, not that nothing was sent. A server that must not act twice reads an `Idempotency-Key` (section 5.3). A response meant as a download should stay on `data-submit="native"`.

### 5.6 Validation and masking

The client side needs additions in five places. None of them changes `<form-field>`'s timing model.

1. **The server round trip** is section 5.5. It is the largest gap: today a server-side failure reaches the user only if it is JSON, keyed by name, and for a control inside `<form-field>`.
2. **Canonical values.** A `formdata` listener can change what is submitted, natively as well as through fetch (measured). So a field can show `(555) 123-4567` and submit `5551234567`. `data-normalize` on a control lists the steps: `trim`, `collapse` (runs of white space), `digits` (keep digits only), `upper`, `lower`, `nfc`, `ascii-digits` (full-width and Arabic-Indic digits to ASCII). They apply to the submitted value; the visible value changes only when the user leaves the field. Without script the user's text is sent as typed, and the server normalises it, as it must anyway.
3. **Masks.** `data-mask` today rewrites what does not fit (V7). The W3C's forms tutorial says validation should be as accommodating as possible of different ways of writing the same value, and its cognitive accessibility guidance has a pattern named "Accept different input formats" (reported). `data-accept` already works that way here. The direction is to accept input liberally, format when the user leaves the field, and never change a character silently. Concretely: a value that does not fit the mask is left as typed and marked invalid, never truncated or shifted; the presets are named for what they are (`phone-us`, `zip-us`, `ssn-us`); the card preset groups 15-, 16- and 19-digit numbers; the `A` token matches letters in any script; and the submitted value is the unformatted one, through the `formdata` hook. The masked field stays a plain text input without script.
4. **Messages in the page's language.** When no `data-message-*` is authored, the field falls back to the browser's `validationMessage`, which is in the language of the browser's interface, not of the page. Today there are three lookups. Per-constraint messages are read from the control, or from the field for a custom element, and nowhere else, and they fill no placeholders (`form-field/logic.js:309-331`, `form-coordinator.js:129-141`). The coordinator's own strings are read from the element and then the form (`form-coordinator.js:64-67`). One shared lookup that continues up the ancestors to `<html>` and fills `{label}`, `{min}`, `{max}` and `{length}` would let a site state its messages once, in its own language, in place of repeating them on every field.
5. **Checks the browser cannot do.** Two were already listed as open in `admin/plans/form-validation-pe.md`: a remote check (`data-validate-url`, debounced, aborted on new input, advisory only since the server checks again on submit) using the existing `data-state="validating"` style hook; and ordering between two fields (`data-min-field`, `data-max-field`) for date and number ranges. For anything application-specific, a registry of named validators is enough; it does not need its own attribute language.

Consistency work that belongs here: the ten form-associated components should agree on the empty value, on `formStateRestoreCallback` and on validity, and `combo-box` should submit the same vocabulary with and without script (V11).

### 5.7 Ease of entry

Most of what makes a form easy on a phone is plain HTML, and the documentation already says so. What is missing is enforcement and examples.

**Lint rules for `vb-check`.** This is the cheapest, widest-reaching work in the document, because the same rules guide people and agents.


| Rule                       | Reports                                                                                                                                                                                        |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vb/input-purpose`         | A field that collects personal data (by `type`, `name` or label: email, telephone, name, address, postal code, card, password, one-time code) with no `autocomplete` token. This is WCAG 1.3.5 |
| `vb/password-autocomplete` | `type="password"` without `current-password` or `new-password`                                                                                                                                 |
| `vb/input-number-misuse`   | `type="number"` on an identifier (postal code, telephone, card number, code); suggests `inputmode="numeric"` with a `pattern`                                                                  |
| `vb/form-file-enctype`     | A file input in a form without `enctype="multipart/form-data"`                                                                                                                                 |
| `vb/form-method`           | `method` other than `get`, `post` or `dialog` (section 5.1)                                                                                                                                    |
| `vb/form-fetch-id`         | `data-submit="fetch"` on a form with no `id`, which cannot re-render                                                                                                                           |
| `vb/form-name-path`        | A malformed or clashing bracket name                                                                                                                                                           |


Two adjustments to existing rules: `vb/known-data-attribute` should cover native form elements, so `data-submit="anything"` stops passing; and labels should be checked in fragments, which the document-only preset skips today.

**Patterns and agent documents.** The sign-in, registration, contact and checkout patterns should use the coordinator, carry a success and an error region, and show `enterkeyhint` and the address-group tokens. The generated agent documents should describe `data-validate` and `data-submit`, which they omit today (V9), together with the server contract.

**Small runtime additions**, each independent:

- One-time codes: use WebOTP where it exists to fill the existing OTP field. `autocomplete="one-time-code"` already covers keyboards that offer the code.
- The wizard sets `enterkeyhint="next"` on steps before the last and `done` on the last, since it already makes Enter behave that way.
- `:autofill` styling, so autofilled fields match the theme. No rule exists today.
- A leave-page warning for a form with unsaved changes (`data-warn-unsaved`), cleared on submit.
- Context the user should not have to type: a hidden field filled with the time zone (`data-fill="timezone"`), which resolves the ambiguity of `datetime-local`.
- `vb-forms.js` is an empty placeholder; either give it this work or remove it.

Passkeys and payment sheets are best served by a pattern page each. They need no library code.

### 5.8 Types and schema

The idea document's position is the right one: the server owns the schema, and the client helps on the way out and checks on the way in, knowing it can be overridden. That argues against shipping a schema validator to the browser and for three smaller things.

1. **HTML already is a schema; derive it.** A form's names, types and constraints map onto JSON Schema almost one to one: `required`, `type="email"` to `format`, `min`/`max`/`step`, `minlength`/`maxlength`, `pattern`, options to `enum`, `multiple` to an array, a lone checkbox to boolean. `vb-check --emit-schema form.html` writes that schema. It costs nothing at runtime and gives the server, the tests and an agent the same statement of what the form sends. The mapping has edges to document: HTML counts `maxlength` in UTF-16 code units and JSON Schema in code points, an HTML `pattern` is anchored and a JSON Schema one is not, and `datetime-local` has no offset.
2. **Check a form against the server's schema.** `vb-check --schema order.schema.json order.html` reports a property with no control, a control with no property, and a constraint that disagrees. This is the same drift check the repository already runs between `api.json` manifests and components, pointed at forms. It is how "the server sets the schema" becomes enforceable without the browser downloading anything.
3. **Let the application bring a validator.** Standard Schema defines one interface (`schema['~standard'].validate(value)`), and its companion Standard JSON Schema converts to JSON Schema. The coordinator can accept such an object for a form and call it on the outgoing value, and on an incoming JSON response before `vb:response` reports success. Issues map to fields by path. Vanilla Breeze ships no validator and the application uses the one it already has.

Types for serialisation come, in order of authority, from the schema when one is supplied, then `data-value-type`, then the control type. The vocabulary is the one in section 5.2: `string`, `number`, `integer`, `boolean` and `json`, with dates kept as ISO strings. `VBRecord.dataSchema` has `string`, `number` and `boolean` today and should gain `integer`, so a form that edits a record and the component that displays it describe it the same way.

**Without JavaScript.** Nothing changes: the browser enforces the constraints HTML can express, and the server enforces the schema.

## 6. Accessibility and internationalisation requirements

These are acceptance criteria for the work in section 5.

**Accessibility**

- After an in-page response, focus goes to one defined place (section 5.4), and the result is announced once.
- While a request is in flight the form has `aria-busy="true"` and the submit control keeps focus: `aria-disabled`, never `disabled`. A request that takes more than about a second is announced as in progress.
- A form-level error is visible text in a region with `role="alert"`, and says what to do next. No outcome ends silently (V3).
- An error names its field and, where the server can say, the fix (WCAG 3.3.1, 3.3.3).
- Nothing blocks paste, autofill or a password manager (WCAG 3.3.8). Masks and character filters are tested with all three.
- Entered data survives every failure, including a timeout and a re-render (WCAG 3.3.7), and selected files survive a re-render. A saved draft survives them too (ground rule 7, V12).
- A destructive or irreversible submission can be confirmed or undone (WCAG 3.3.4).
- Formatting changes happen when the user leaves a field, not on each keystroke, and never during composition with an input method editor.

**Internationalisation**

- Every string the scripts can show has an override, and the lookup reaches `<html>` (section 5.6). No default English text is unreachable, as "Email is required." in the newsletter utility is today.
- Messages with a count use `Intl.PluralRules`, as the error summary already does.
- Presets that encode one country's format say so in their name.
- Letter classes use Unicode properties. `[a-zA-Z]` rejects most of the world's names.
- A numeric text field is parsed with the page locale's separators before `data-value-type="number"` is applied.
- `dirname` entries, which carry a field's text direction, are included in JSON as they are in form data.
- Length limits are described to the user in the unit that is enforced, and the word counter says when it cannot count a script that does not separate words with spaces.
- Locale is resolved the same way everywhere: nearest `[lang]`, then `<html lang>`, then the browser. `stepper-wc` reads `<html lang>` only today.

## 7. Security notes

- **`/go/email` is decided (decision 9) and is the first step.** It accepts a request from any origin and sends to the `to` address in the request (`functions/_lib/go/email.js:53-58`, `shared.js:5-9`); the client utility takes that address from a `data-vb-email-to` attribute or from the form data (`src/utils/email-form-init.js:90`). With a mail key configured, anyone can use the endpoint to send email to any address with text of their choosing: an unknown template name is not refused, and its data is placed in the message. The live site is not sending mail today. Its production Pages project has no secrets set (measured with `wrangler pages secret list`), `wrangler.toml` says the mail key lives there, and without the key the function records the request in KV and answers 202. What is exposed now is therefore the published contract and the three reference implementations, which give an open relay to anyone who deploys them with a key, and an unauthenticated write to KV on the live site. The fix is decision 9: mail is sent only by server code, and no public endpoint takes a recipient.
- **Cross-site requests.** The helper's `Sec-Fetch-Site` check goes on every unsafe endpoint. `Access-Control-Allow-Origin: *` comes off endpoints that change state.
- **First party by default** (ground rule 8, from decision 7). Today that means five things. Fetch mode sends cookies only to the page's own origin, which is `fetch()`'s default and stays. A field is promoted to a header only for the page's own origin. Response HTML is rendered only from the page's own origin. `VBService` calls `/go` on the page's own origin unless it is configured otherwise. And the helper refuses an unsafe request from another site unless its origin is on a configured list, which is empty by default.
- **Third-party use is left for a later design, deliberately.** It has two directions: a form here that posts to a service elsewhere (a form back end for a static site, or `/go` hosted on another origin, which the service contracts page already allows), and another site that posts to an endpoint here. That design has to say how an origin is allowed on both sides, whether credentials ever cross, what a form shows when the other side's answer cannot be read, and whether HTML from another origin is ever rendered, which would need the sanitiser. Until then a cross-origin `action` in fetch mode gets the reduced behaviour already described: no cookies, no promoted headers, no rendered HTML, and an outcome read from the status and from JSON.
- **Markup is not a trust boundary.** Recipients, prices, roles and identifiers in hidden fields are suggestions. The contract's fifth rule says so, and the patterns should show the server deciding.
- **Injected markup.** The sanitiser strips the new attributes (section 5.3). `formaction` on an injected button is already handled.
- **Custom headers stay same-origin**, so a token is never promoted to a header on a cross-origin post.
- **Bot protection.** `_vb_score` is unsigned and read by no server code. It should be documented as advisory or wired to a server check; that decision belongs with `admin/research/form-bot-strategy.md` and not here.

## 8. Where the work lands


| Piece                                                                                                                              | Where                                                                                                                                 | Notes                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The contract (request rules, name paths, value types, outcomes, error format, server-rendered error markup, the five server rules) | `admin/specs/form-submission-v1.md`                                                                                                   | A versioned specification like the others in that directory, written so a test suite can be derived from it                                                                                                                                                                                                                                |
| Request builder and outcome reader                                                                                                 | `src/lib/form-request.js`, used by the coordinator                                                                                    | Pure functions with no dependency on the rest of the library, and their own export, so html-star or a separate package can take the file later without a rewrite                                                                                                                                                                           |
| Gate, rendering, events, states                                                                                                    | `src/lib/form-coordinator.js`                                                                                                         | The coordinator loads in every bundle and the built bundles inline dynamic imports (`lazy-guards.js:27-33`), so this adds to core. The budget is raised in the usual way until the code-split work (`v6qb`) can move it                                                                                                                    |
| Email and newsletter forms                                                                                                         | `src/utils/`                                                                                                                          | Keep their endpoints and payloads, and reuse the gate, the serialiser, the in-flight guard and the status regions. The newsletter preferences mode, which sends two computed requests, stays custom                                                                                                                                        |
| Conformance tests                                                                                                                  | `tests/` here for script off and fetch mode; html-star's suite for the combined case, in its own later step                                                  | html-star already has Vanilla Breeze as a development dependency. This repository does not depend on html-star and should not start to                                                                                                                                                                                                     |
| Lint rules, `--emit-schema`, `--schema`                                                                                            | `src/htmlvalidate/`, `bin/vb-check.js`                                                                                                | `enctype="application/json"` already passes; `method` values other than `get`, `post` and `dialog` are rejected by the generic rule today and should be reported by `vb/form-method` with the fix                                                                                                                                          |
| Documentation                                                                                                                      | attribute pages for `data-validate` and `data-submit`; a "Forms and servers" page; the patterns; `src/llms/preamble.md` and the skill | The request a form will send is worth showing live in the docs; `http-component` already renders requests and responses                                                                                                                                                                                                                    |
| Server helper                                                                                                                      | `functions/_lib/` first, mirrored in `admin/reference-implementations/`                                                               | `readForm(request)`, `guard(request)`, `invalid(request, errors, render)`, `seeOther(url)`. Published only when a second consumer (html-star-server, Vanilla Press) needs it                                                                                                                                                               |
| A back end for tests                                                                                                               | `scripts/test-server.mjs`                                                                                                             | It ignores the method and serves files today, so no test can exercise a redirect or an error round trip. The documentation site also gets live demo endpoints (decision 10)                                                                                                                                                       |
| html-star                                                                                                                          | its own repository                                                                                                                    | The last step (`64nyu`, decision 1). Delegated submit listener that respects `defaultPrevented`; H1 to H4; render from `vb:response`; the `<template for>` prototype; a name for its transient target state that Vanilla Breeze does not style (X2); one request discriminator in place of `X-Requested-With: htmlstar` in the library and `X-Star-Request` in html-star-server |


Not proposed, deliberately:

- a JSON Schema validator in the browser bundle;
- a swap engine or a target attribute in Vanilla Breeze;
- reusing the native `target` attribute for selectors;
- generating forms from a schema at runtime;
- an offline queue or optimistic updates, which are application-mode concerns and closer to Montane;
- QUERY, until servers and caches support it.

## 9. Suggested order

Each step is usable on its own. The order follows the decisions: the security fix, then everything in Vanilla Breeze, then html-star.

1. **Close `/go/email`** (decision 9). Mail is sent only by server code and no public endpoint takes a recipient. The contract page, the client utility and the three reference implementations change with it.
2. **Fix what is broken in Vanilla Breeze.** In the coordinator: the in-flight guard (V1), an error in place of a silent change (V2), a visible message for every server error (V3), navigating after a redirect (V5), `data-submit` on its own (V6), and a success that says so (V13). In the email and newsletter utilities: yielding to validation (V8). In autosave: keeping the draft until the submission has worked (V12). In the mask: stop changing digits (V7), leaving the wider rework to step 5. In the stylesheet: hide a form's other children on success only when it has a success element, which also removes Vanilla Breeze's half of X2. There is no new surface in any of this. Verified by tests against a test server that can answer with a redirect, a 422, a 500 and no answer at all.
3. **The contract and the request code.** The specification, `form-request.js`, methods, JSON, headers, outcomes, the form re-render (which fixes V4 and needs V10), the three events, the server helper, and the first-party endpoints accepting form posts. The JSON rules depend on the form-associated components agreeing on their empty value (V11), so that comes first within this step. Verified by one conformance suite that runs each case with script off and in fetch mode.
4. **Discoverability and lint.** Attribute pages, patterns, agent documents, the `vb-check` rules in section 5.7, and the demo endpoints (decision 10), which are built on the server helper from step 3. The documentation states the interim rule from section 4.2: one library per form. This can run alongside step 3.
5. **Entry quality.** Canonical values, the mask rework, messages by page language, and the small runtime additions.
6. **Schema tooling**, and then the two items in Vanilla Breeze that need a prototype first: the remote check and a runtime validator hook.
7. **html-star** (`64nyu`). H1 to H4, the delegated listener that fixes X1, rendering from `vb:response`, its state name (X2), one request header name, and the `<template for>` prototype. The combined cases then join html-star's test suite, and Vanilla Breeze can decide whether to read patches from responses. H1 to H4 are plain defects with no dependency on anything here, so they can be fixed earlier whenever html-star is next worked on.

## 10. Decisions

Thomas answered all ten on 2 December 2026. Each item keeps my recommendation, his note as he wrote it, and the outcome.

1. **Which library builds and sends the request.** Recommended: Vanilla Breeze's coordinator, with the request code as a dependency-free module, and html-star deferring to it for forms. The alternatives are to make html-star the only sender and leave the coordinator as a validation gate, or to create a third package now. The first leaves Vanilla Breeze's own forms unable to use a method or JSON without html-star. The second is where this may end up, but is premature before the contract has been used.  
  
Thomas: Let's do Vanilla Breeze first, html-star later

**Outcome.** Vanilla Breeze's coordinator builds and sends the request, with the request code as a dependency-free module. Everything in html-star, its own defects included, moves to the last step (section 9, `64nyu`). Until then a form belongs to one library (section 4.2).  

2. **How a method is declared.** Recommended: the `_method` field, with `method="put"` accepted under script and reported by `vb-check`, and `data-method` kept in html-star for elements that are not forms. The alternative is `data-method` on forms too. It is more visible in markup, but without script it sends a plain POST that tells the server nothing about the intent.  
  
Thomas: Field as the data-\* attribute would need JS to send and would eliminate the progressive enhancement

**Outcome.** The `_method` field, for that reason. `method="put"` written on the form still works when script runs, and `vb-check` reports it.  

3. **A request header that identifies the library.** Recommended: none in Vanilla Breeze, relying on `Accept` and `Sec-Fetch-Dest`. The alternative is to send `X-Requested-With: XMLHttpRequest`, which Rails, Laravel, Symfony and Express recognise without configuration. Either way html-star and html-star-server should settle on one name.  
  
Thomas: X-Requested-With: XMLHttpRequest makes it backend neutral which is important to us, but less tends to be more so I prefer the no extension header.  We should make the header opt in then?

**Outcome.** No header by default, and yes, opt-in. It needs no new attribute: one form opts in with a header-only field, and a whole site with one `vb:request` listener (sections 5.3 and 5.5). On neutrality, `Sec-Fetch-Dest: empty` is as neutral as a header can be: the browser sets it, every server can read it and script cannot forge it. What `X-Requested-With` adds is that Rails, Laravel, Symfony and Express already have a test for it.  
  

4. **The error format.** Recommended: document RFC 9457 with an `errors` array, keep reading the current map, and retire the third shape in the validation skill.  
  
Thomas: yes use RFC 9457

**Outcome.** RFC 9457 problem JSON with an `errors` array is the documented format, and what the first-party form endpoints return. The reader also accepts the name-to-message map, because Laravel and ASP.NET send it by default. The third shape leaves the validation skill. One point for the plan: the other `/go` services still use their own error envelope, and moving them to RFC 9457 as well would leave the project with one error format.  

5. **Fetch mode's default encoding.** Recommended: match the browser (urlencoded) and add the lint rule for file inputs. This changes current behaviour.  
  
Thomas: Yes always use default rendering of browser for progressive enhancement

**Outcome.** Fetch mode sends what the browser would: urlencoded unless `enctype` says otherwise, and GET when `method` is missing. The `vb/form-file-enctype` rule catches the mistake the old default was hiding.  

6. **Masks.** Recommended: the forgiving behaviour in section 5.6, with presets renamed for their region and the unformatted value submitted. This is a breaking change to `data-mask`, acceptable before release.  
  
Thomas: Ok agree

**Outcome.** As recommended.  

7. **First-party endpoints.** Recommended: make them follow the contract as part of step 3, so the library's own contact and newsletter forms work without script and serve as the reference.

Thomas: Yes and generally we want to address awareness of 3rd party use in the future, we should be first party by default

**Outcome.** The first-party endpoints follow the contract in step 3. The second half of this note is now ground rule 8, and section 7 says what first party by default means today and what a later third-party design has to answer.  

8. **Timing of `<template for>`.** Recommended: prototype in html-star, as its notes plan, before Vanilla Breeze reads patches from responses.  
  
Thomas: agree

**Outcome.** As recommended. It belongs to the html-star step.

9. **`/go/email`.** Recommended: a public endpoint never takes a recipient. A contact endpoint sends to an address held in the server's configuration. Mail addressed to a visitor (a newsletter welcome, a page-watch alert) is sent only by server code that has the address from its own records, never because a browser asked. `/go/email` itself stays as the internal sender, callable only with a server secret. This changes the contract published at `/docs/extensibility/service-contracts/` and the three reference implementations, and the origin check needs a configured list for back ends on another origin, which that page describes. The alternative keeps the contract and adds a per-template list of allowed recipients; it is a smaller change and leaves the endpoint open to any caller for the contact template.  
  
Thomas: esp for mail relays it must be server-side we never send such things

**Outcome.** Mail is sent only by server code. No public endpoint takes a recipient, the client utility loses `data-vb-email-to` and its `to` field, and `/go/email` becomes an internal sender behind a server secret. This is step 1. The live site is not sending mail today (section 7), so what this closes is the published contract, the reference implementations and the open write to KV.  

10. **Live demo endpoints.** Recommended: a few demo-only Pages Functions that validate and echo, with no storage and no email, so the documentation can show a real error round trip with and without script. The alternative is to keep demos mocked in the page, as the one fetch-mode demo is today (it replaces `window.fetch`), which cannot show the case without script at all.  
  
Thomas: yes we need some canned demos

**Outcome.** A few demo-only Pages Functions that validate and echo, with no storage and no mail, built on the server helper (step 4).  


Calls I made that you may want to check:

- names: `data-value-type` (because `data-type` is taken), `data-response`, `data-header`, and the outcome names in section 5.5;
- `data-error` taking the outcome's name, which renames today's empty value and `network`;
- a missing `method` meaning GET in fetch mode, as in the browser, where today it means POST;
- response HTML rendered only from the page's own origin, without the sanitiser, with scripts not run;
- redirect handling: navigate by default, with a 2xx carrying `Location` from the server helper;
- error keys matched to fields as paths, ignoring case and bracket or dot style;
- a 30-second limit on a request without files, set in milliseconds with `data-timeout`;
- a `205 Reset Content` response clearing the form.  
  
Thomas: not sure we want to reset the form after a timeout because if so we would lose user work

**Reply.** Agreed, and nothing is reset after a timeout. That line ran two separate calls together, and they are now two bullets. When the limit passes, the request is abandoned and a message is shown. The fields, the files and the saved draft stay as they were, and the user can send again (section 5.5, and now ground rule 7). A 205 is different: it is a success status that a server sends on purpose, after it has stored the data, to clear the form for another entry. Checking this turned up a real case of the loss this note describes: draft autosave deletes its draft on every submit, including one that fails (V12, measured).

Left to whoever builds it: how a fragment is told from a full page; how `<form-field>` marks a server-supplied message; the internal shape of `form-request.js`; and the wording of default messages.

## 11. What would change this recommendation

- If PUT, PATCH and DELETE ship in a browser, `method="put"` becomes the primary spelling and `_method` the fallback. The request rules in 5.1 were chosen to match the proposal, so only the lint rule changes.
- If a second engine ships `<template for>`, reading patches moves from "prototype in html-star" to core behaviour, and form-named targets matter less.
- If the code-split work lands first, the request code can load only for forms that use it, and the size question in section 8 goes away.
- If third-party use becomes a goal (ground rule 8 leaves it for later), the server contract matters less for those forms, and `data-response="json"` with the event path matters more.

## Appendix A: measurements

Headless Chromium 147.0.7727.15 (the Playwright build this repository pins), a local HTTP server, Vanilla Breeze loaded from `src/`, html-star from `dist/html-star.js`. The probe scripts were throwaway and are deleted.

**Requests sent by a form**


| Case                                                         | Result                                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Native `<form method="put">`                                 | `GET /submit?title=T`                                                                 |
| VB fetch mode, `method="put"`                                | `POST`, multipart                                                                     |
| VB fetch mode, `enctype="application/json"`                  | `POST`, urlencoded, body `title=T&qty=3`; the unchecked checkbox is absent            |
| VB fetch mode, Enter pressed twice                           | two `POST` requests                                                                   |
| VB fetch mode, server answers 303                            | `POST`, then `GET /done`; the page stays, `data-success` is set                       |
| VB fetch mode, 422 with an HTML body                         | `data-error="network"`, text "Something went wrong. Please try again."                |
| VB fetch mode, 422 with `{ errors: { email, code, _form } }` | `email` (inside `<form-field>`) shown; `code` (bare input) and `_form` appear nowhere |
| html-star, GET form with `q=hello`                           | `GET /search`, no query string                                                        |
| html-star, POST form, button `name="intent" value="save"`    | body holds `title` only                                                               |
| html-star, POST form, button with `formaction="/delete"`     | `GET /delete`, no body                                                                |
| html-star, 422 with an HTML body                             | target empty; `data-error`, `data-error-message="Unprocessable Entity"`               |
| html-star, `data-method="put"` with `data-headers`           | `PUT`, multipart, header present                                                      |
| html-star, POST then 303, with `data-push`                   | content of `/done` in the target; address bar shows `/redirect`                       |
| `data-validate` with `data-target`, invalid                  | one `POST` sent; field marked invalid                                                 |
| `data-validate` with `data-target`, valid                    | two identical `POST` requests                                                         |


Both libraries' fetch requests carried `Accept: */*`, `Sec-Fetch-Site: same-origin`, `Sec-Fetch-Mode: cors`, `Sec-Fetch-Dest: empty`. The native navigation carried `Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`.

**Platform behaviour**


| Case                                                                                            | Result                                                                                                                                    |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Native form with `target` naming an iframe                                                      | `Sec-Fetch-Dest: iframe`                                                                                                                  |
| `formdata` listener on a native submission                                                      | body `phone=5551234567` from the visible `(555) 123-4567`                                                                                 |
| Hidden `_method=put` followed in the markup by a clicked button `name="_method" value="delete"` | body `…&_method=put&_method=delete`, the order of the markup                                                                              |
| `fetch()` after 301 or 302                                                                      | POST becomes GET; PUT is repeated with its body; DELETE is repeated                                                                       |
| `fetch()` after 303                                                                             | POST, PUT and DELETE all become GET                                                                                                       |
| `fetch()` after 307 or 308                                                                      | method and body are kept                                                                                                                  |
| `b.files = a.files` between two file inputs                                                     | the file is carried over                                                                                                                  |
| A document rewritten in place with `document.open()`, `write()`, `close()`                      | its module script does not run again; its classic script does; a `MutationObserver` on the old body reports nothing for the new one       |
| `<?marker name="x">`, `<?start name="g">`, `<?end>` parsed by Chromium 147                      | comment nodes with the text `?marker name="x"`, `?start name="g"`, `?end`                                                                 |
| Present in Chromium 147                                                                         | `setHTML`, `setHTMLUnsafe`, the Navigation API, `field-sizing`, `appearance: base-select`, `commandfor`. Absent: `streamAppendHTMLUnsafe` |


**`vb-check` today, on markup that uses the proposed conventions**


| Markup                                                                 | Result                                              |
| ---------------------------------------------------------------------- | --------------------------------------------------- |
| `method="put"`                                                         | error: `Attribute "method" has invalid value "put"` |
| `enctype="application/json"`, bracket names, `data-header` on an input | no report                                           |
| `data-submit="anything"`                                               | no report                                           |
| `type="number"` on a postal code field                                 | no report                                           |
| A hidden `_method` and a submit button named `_method` in one form     | error: `Duplicate form control name "_method"`      |


**`data-mask`**


| Input                                   | Result                                            |
| --------------------------------------- | ------------------------------------------------- |
| `phone`, value set to `+1 555 123 4567` | `(155) 512-3456`, valid                           |
| `phone`, typed `15551234567`            | `(155) 512-3456`                                  |
| `phone`, value set to `555.123.4567`    | `(555) 123-4567`                                  |
| `credit-card`, 15-digit number          | `3782 8224 6310 005`, "Enter the complete value." |
| `credit-card`, 19-digit number          | cut to 16 digits                                  |


**Added in the review**

| Case | Result |
| --- | --- |
| VB fetch mode, 200, no `[data-form-success]` authored | every child of the form is hidden: height 208 px before and 0 after, no text, no status region, focus on `<body>` |
| `data-autosave` with fetch mode, server answers 500 | the stored draft is gone straight after the submit; the text is still in the page; a later visit shows an empty field |
| `data-autosave`, submission stopped by validation, no request sent | the same |
| `data-autosave`, server never answers | the same, and the form is still in its sending state after three seconds |
| A hidden input with `data-header` and no `name`, native GET | `GET /echo?q=hello`; the control is in `form.elements` and not in `FormData` |
| The same field in `vb-check` | no report |
| html-star POST form, plus a later submit listener on the form that cancels and stops propagation, in the bubble phase | one `POST`: html-star's listener had already run |
| The same listener in the capture phase | no request |
| `wrangler pages secret list` for the production Pages project | no secrets |

## Appendix B: sources

Platform and standards

- Chrome for Developers, "Declarative partial updates" (19 May 2026, updated 8 September 2026): [https://developer.chrome.com/blog/declarative-partial-updates](https://developer.chrome.com/blog/declarative-partial-updates)
- WICG explainers for patching, the new insertion methods, route matching and fragment include: [https://github.com/WICG/declarative-partial-updates](https://github.com/WICG/declarative-partial-updates)
- whatwg/html#11818, "Add `<template for>` for declarative out-of-order streaming" (merged 20 August 2026): [https://github.com/whatwg/html/pull/11818](https://github.com/whatwg/html/pull/11818)
- Vendor positions: [https://github.com/mozilla/standards-positions/issues/1369](https://github.com/mozilla/standards-positions/issues/1369), [https://github.com/WebKit/standards-positions/issues/628](https://github.com/WebKit/standards-positions/issues/628)
- Triptych proposals: [https://triptychproject.org/](https://triptychproject.org/), [https://triptychproject.org/proposals/form-http-methods](https://triptychproject.org/proposals/form-http-methods), [https://triptychproject.org/proposals/button-actions](https://triptychproject.org/proposals/button-actions), [https://triptychproject.org/proposals/partial-page-replacement](https://triptychproject.org/proposals/partial-page-replacement), [https://github.com/whatwg/html/issues/12330](https://github.com/whatwg/html/issues/12330)
- RFC 10008, The HTTP QUERY Method, as reported by InfoQ: [https://www.infoq.com/news/2026/09/http-query-method/](https://www.infoq.com/news/2026/09/http-query-method/)
- RFC 9457, Problem Details for HTTP APIs: [https://www.rfc-editor.org/rfc/rfc9457.html](https://www.rfc-editor.org/rfc/rfc9457.html)
- W3C, HTML JSON form submission (Note, 2015): [https://www.w3.org/TR/html-json-forms/](https://www.w3.org/TR/html-json-forms/)
- The Idempotency-Key HTTP Header Field (Internet-Draft): [https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)
- Standard Schema: [https://standardschema.dev/](https://standardschema.dev/)
- Navigation API, Baseline: [https://web.dev/blog/baseline-navigation-api](https://web.dev/blog/baseline-navigation-api)
- `field-sizing`, Baseline digest for June 2026: [https://web.dev/blog/baseline-digest-jun-2026](https://web.dev/blog/baseline-digest-jun-2026)
- Invoker Commands API: [https://developer.mozilla.org/docs/Web/API/Invoker_Commands_API](https://developer.mozilla.org/docs/Web/API/Invoker_Commands_API)
- Customizable select: [https://caniuse.com/wf-customizable-select](https://caniuse.com/wf-customizable-select), [https://webkit.org/blog/18117/the-golden-rule-of-customizable-select/](https://webkit.org/blog/18117/the-golden-rule-of-customizable-select/)
- HTML Sanitizer API: [https://developer.mozilla.org/docs/Web/API/HTML_Sanitizer_API](https://developer.mozilla.org/docs/Web/API/HTML_Sanitizer_API), [https://hacks.mozilla.org/2026/02/goodbye-innerhtml-hello-sethtml-stronger-xss-protection-in-firefox-148/](https://hacks.mozilla.org/2026/02/goodbye-innerhtml-hello-sethtml-stronger-xss-protection-in-firefox-148/)
- Open UI, "Richer text fields" (input masking among its themes): [https://open-ui.org/components/richer-text-fields.explainer](https://open-ui.org/components/richer-text-fields.explainer)
- W3C WAI, forms tutorial, "Validating Input": [https://www.w3.org/WAI/tutorials/forms/validation/](https://www.w3.org/WAI/tutorials/forms/validation/); cognitive accessibility pattern "Accept different input formats": [https://www.w3.org/WAI/WCAG2/supplemental/patterns/o4p08-input-formats](https://www.w3.org/WAI/WCAG2/supplemental/patterns/o4p08-input-formats)

CSRF without tokens

- Filippo Valsorda, "Cross-Site Request Forgery": [https://words.filippo.io/csrf/](https://words.filippo.io/csrf/)
- Go `net/http` `CrossOriginProtection`: [https://go.dev/src/net/http/csrf.go](https://go.dev/src/net/http/csrf.go)
- Rails `RequestForgeryProtection` (edge): [https://edgeapi.rubyonrails.org/classes/ActionController/RequestForgeryProtection.html](https://edgeapi.rubyonrails.org/classes/ActionController/RequestForgeryProtection.html)

Other libraries

- htmx 4.0.0 (28 August 2026), which now swaps 4xx and 5xx responses by default, has per-status rules (`hx-status:422`), makes inheritance explicit, and adds `hx-query`: [https://four.htmx.org/docs/whats-new-in-htmx-4](https://four.htmx.org/docs/whats-new-in-htmx-4), [https://four.htmx.org/announcements/2026-08-28-htmx-4.0.0-is-released](https://four.htmx.org/announcements/2026-08-28-htmx-4.0.0-is-released)

Not verified: the Chrome version numbers for `<template for>` (150) and the streaming methods (157) come from the Chrome post's support tables, and I could not confirm them on chromestatus. The Rails 8.2 behaviour comes from pre-release notes. Whether Chrome's stable `setHTML()` release was 146 is reported inconsistently; it is present in Chromium 147.

In this repository: `admin/plans/form-validation-pe.md`, `admin/reference/form-validation.md` (a stale snapshot from February 2026), `admin/plans/april13-plan/`, `admin/research/semtx-comparison.md`. In html-star: `declarative-partial-updates.md`, `prototype-declarative-partial-updates.md`, `enhance-for-html-star.md`.