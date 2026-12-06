# Vanilla Breeze Form Submission Contract — v1.0

> **Status:** version 1, 2026-12-05. Vanilla Breeze only; html-star adopts it in its own step.
> **Owner:** Form Next ([design document](../../docs/plans/form-next-design.md))
> **Implemented by:** `src/lib/form-request.js` (the request and the reading of a response), `src/lib/form-coordinator.js` (the gate, the rendering, the events), `functions/_lib/go/form.js` (the server rules)
> **Source of truth:** this file. Where the design document and this file differ, this file is right.

This is the contract between a form in a page, the script that may send it, and the server that answers it. A server that follows section 11 works with a form that has no script, with `data-submit="fetch"`, and with any other client that follows sections 1 to 5.

Every rule has an id, and a test that pins a rule names the id in its title, in square brackets.

**What is built (2026-12-06).** All of it. There are 69 rules, and `tests/unit/form-spec-coverage.test.js` fails when one of them is named by no test. The library's own endpoints follow section 11: `/go/contact` and the two `/go/newsletter` POST routes read a form however it was sent and answer a navigation with a page, and every `/go` route that changes something refuses another site. The contact and newsletter form utilities are adapters on fetch mode: they replace the request in `vb:request` and report from `vb:response`.

Five ground rules stand behind the rules below:

1. Every feature states what happens without JavaScript. A header cannot be sent without script, so nothing essential depends on one.
2. One piece of code sends a given form. Everything else joins in through events.
3. The same markup produces the same request with and without script, unless the author asked for an enhancement.
4. A failure never costs the user their input: a request that fails, runs out of time or is refused leaves every field, every selected file and any saved draft as it was.
5. First party by default: cookies go only to the page's own origin, a header is promoted only on a request sent there, and only HTML from there is rendered. One limit is the browser's: when that server answers with a redirect to another origin, the browser follows it with the same headers if the other origin allows them (it removes `Authorization` itself).

The rules of sections 1 to 10 describe a form with `data-submit="fetch"`, called fetch mode. Without script, and with `data-submit="native"`, the browser sends the form and the server's rules (section 11) make the result the same.

## 1. Method and address

| Id | Rule |
| --- | --- |
| F-M1 | The native method is the submitter's `formmethod`, else the form's `method`, else `get`. |
| F-M2 | A `_method` entry is honoured only when the native method is `post`. Its value is `put`, `patch` or `delete`, in any case. |
| F-M3 | Any other `_method` value, and a `method` other than `get`, `post`, `put`, `patch` or `delete`, is an authoring error: nothing is sent, the form-level error shows, the console names the element. |
| F-M4 | When a hidden field and the clicked button both name `_method`, the button's value is used and the console says so. |
| F-M5 | The `_method` entry is not sent. |
| F-M6 | PUT and PATCH carry the body a POST would. GET and DELETE carry none: their entries are the query string. |
| F-M7 | The address is the submitter's `formaction`, else the form's `action`, else the page's own address. Method, address and encoding are read from attributes. |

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

A form declares its method one way: a hidden field, or named buttons, never both (F-M4 says what happens when it does). `method="put"` written on the form works when script runs; without script the browser sends it as a GET, so the `_method` field is the form to write.

The attributes are read as authored (F-M7) because a control named `action`, `method` or `id` replaces the form property of that name. They are read as the browser reads them: without regard to case and with nothing trimmed, so `method=" post "` is not a method. An empty `formmethod` on the pressed button is the browser's default, GET, and an empty `formenctype` is urlencoded.

`method="dialog"`, on the form or as `formmethod` on a dialog's Cancel button, is not a request. It closes the dialog and sends nothing, so the browser is handed the submission in every mode, after validation unless the button has `formnovalidate`.

Where a browser cannot tell `FormData` which button was pressed (Safari before 16.4), the button's entry is added, so a button named `_method` still chooses the method there.

**Without JavaScript:** a POST that carries `_method`. The server treats it as that method (F-Z1).

## 2. Encoding

| Id | Rule |
| --- | --- |
| F-E1 | The encoding is the submitter's `formenctype`, else the form's `enctype`, else `application/x-www-form-urlencoded`. |
| F-E2 | The encodings are urlencoded, `multipart/form-data`, `text/plain` and `application/json`. Any other is an authoring error. |
| F-E3 | A JSON form with a file selected is sent as multipart. |
| F-E4 | urlencoded and `text/plain` send a file's name, as the browser does. |

A form with a file input needs `enctype="multipart/form-data"`, with and without script. When a file is selected and the encoding sends only its name, the console says so. The same goes for a GET or DELETE, whose query carries the name.

A form post is sent as the browser sends it, byte for byte where that can be checked: a line break is CR LF in urlencoded, `text/plain` and a query, and the `Content-Type` is the bare type with no `charset`. JSON carries the line break the control holds.

**Without JavaScript:** the browser does not know `application/json` and sends urlencoded with the same names. The server builds the same structure from either (F-Z1), with text values. A file input in a JSON form sends only the file's name then, so a form that takes a file should say `multipart/form-data`.

## 3. Name paths

| Id | Rule |
| --- | --- |
| F-N1 | `a[b]` is an object key, `a[0]` an array index, and a trailing `a[]` appends. |
| F-N2 | A malformed path is one literal key: a name that starts with `[`, an unclosed `[`, text after `]`, or `[]` that is not last. |
| F-N3 | An index is 0 to 999 and a path has at most 8 segments. Beyond either, the name is one literal key. |
| F-N4 | `__proto__`, `constructor` and `prototype` are ordinary keys. No prototype changes. |
| F-N5 | A second value for the same place makes a list of both. A key under a list turns the list into an object keyed by its indices. A container under a plain value keeps that value under the empty key. |

```html
<input name="customer[email]" type="email">
<input name="items[0][sku]" value="A-100">
<input name="items[0][qty]" type="number" value="2">
<select name="tags[]" multiple>…</select>
```

```json
{ "customer": { "email": "a@example.com" }, "items": [{ "sku": "A-100", "qty": 2 }], "tags": [] }
```

A segment of digits is an index when it is `0` or has no leading zero; `a[01]` is the key `"01"`. A dot is not part of the syntax: `c.dir` is one key. An empty name is a key like any other. A name that appends (`a[]`) joins the list two earlier values of `a` made, whichever came first.

The client and the server each implement these rules. They are held together by one set of vectors, `tests/fixtures/form-contract/paths.json`, which both test suites read.

## 4. JSON values

These rules apply when the encoding is `application/json`.

| Id | Rule |
| --- | --- |
| F-J1 | Text-like inputs, `textarea`, `hidden`, date and time inputs give a string. |
| F-J2 | `type="number"` and `type="range"` give a number, `null` when empty. |
| F-J3 | One checkbox with no `value` attribute gives `true` or `false`. |
| F-J4 | One checkbox with a `value` attribute gives that value when checked and no key when not. |
| F-J5 | Two or more checkboxes of one name, or a name ending `[]`, give an array of the checked values, possibly empty. |
| F-J6 | A radio group gives the checked value, `null` when none is checked. |
| F-J7 | A `select` gives a string, `null` when nothing is selected. `select[multiple]` always gives an array. |
| F-J8 | A form-associated custom element gives the entries it set: none leaves the key out, one is a string, several are an array. With a `multiple` attribute it is always an array. |
| F-J9 | `data-value-type` (`string`, `number`, `integer`, `boolean`, `json`) coerces the value. One that cannot be coerced makes the control invalid; with `formnovalidate` it is sent as text. |
| F-J10 | Several controls of one plain name that are not checkboxes or radios give an array in tree order. |
| F-J11 | A hidden input and a checkbox of one name give the checkbox's value when checked and the hidden value when not. The same holds for a hidden input and a radio group. |
| F-J12 | Values are taken from the form data set, so a `formdata` listener's change is what is sent. A name no control has gives a string. |
| F-J13 | A number in a text field is read with the page locale's separators. |

The shape of a value is decided by the controls in the form, never by how many values happen to be submitted: a group with one box checked is still an array. Every control of a name counts, a disabled one too, so a group keeps its shape when one of its members is switched off. A name whose controls are all disabled gives no key, as in a form post.

A custom element is the one control the form cannot see inside, so its shape follows its entries (F-J8), as it does in the form data set: a component with nothing chosen leaves its key out. Three things state a fixed shape:

- A `multiple` attribute on the element makes it always an array, as it does for a `select`: `<combo-box multiple>` gives `[]`, `["a"]` and `["a", "b"]`.
- A name ending `[]` is always an array, possibly empty, whatever carries it: a custom element, one checkbox, a radio group.
- `data-value-type` on the element gives its type: `<star-rating name="stars" data-value-type="integer">` gives `4`, not `"4"`.

`data-value-type` and `data-header` describe how a named field is sent, so they are written on the control that has the `name`. A component that wraps an input (`combo-box`, `date-picker`, `time-picker`, `color-picker`) takes the name from that input, and takes these attributes with it.

`data-value-type` coerces like this. It is checked when the form is submitted, whatever the encoding, and its message is `data-message-value-type` on the control, else on the form (default "Enter a valid value."). A native control whose value does not fit becomes invalid with that message, and valid again as soon as the value fits. A custom element has no validity a form can set: inside a `<form-field>` the field carries the message and the submission stops; outside one its text is sent and the server decides. A control that sends nothing is not judged: a box that is not checked, a control with no name. A control that cannot be invalid (hidden, read-only) is not stopped either: a value of its that does not fit is sent as text, and the console says so. The type's name is read without regard to case.

| Type | Accepts | Empty text |
| --- | --- | --- |
| `string` | anything | `""` |
| `number` | a number; a whole number must be one a JSON number holds exactly | `null` |
| `integer` | a whole number that a JSON number holds exactly (up to 9007199254740991) | `null` |
| `boolean` | `true`, `1`, `on`, `yes` and `false`, `0`, `off`, `no`, in any case | `false` |
| `json` | any JSON text | `null` |

How a number is read depends on who wrote it (F-J13). Text a person typed, in a text-like `input` or a `textarea` they can type in, is read as the nearest `[lang]` writes numbers (with no `lang` anywhere, as the browser's language does). Every other value was written by code (a hidden input, a read-only field, a `select`, a number input, a custom element) and is read as code writes a number, whatever the page's language.

A typed number is read in two steps:

1. As that language writes it. `1.234,56` in a German page and `1,234.56` in an English one are both 1234.56, and `1.234` in a German page is 1234. A group separator counts only where the language puts one: after one to three digits with no leading zero, with three digits after the last one. So `0.500` in a German page is not five hundred.
2. Failing that, as a number written another common way, when it can mean only one thing. Either mark may be the decimal (`3.5` in a German page, `3,5` in an English one: a phone's decimal key follows the device, not the page); with both marks the last is the decimal (`1,234.56` anywhere); one mark more than once can only be grouping (`1.234.567`); a space or an apostrophe only ever groups; digits of any script are read (`１２３`, `١٢٣`).

A number that could mean two things is refused, not guessed: one mark alone, with three digits after it and more than a zero before it, in a language that does not group with that mark. `1000,000` in an English page could be a thousand or a million, so the field is invalid. No reading is ever a thousand times what a careful reader would take the text to say.

**Without JavaScript:** the server receives the same structure with text values and applies its own schema. An unchecked box is absent from a native post and `false` in JSON, so a server treats "absent" as `false` for the fields its schema marks as boolean. A number arrives as the text that was typed (`1.234,56`), and so it does in a urlencoded form with script: a server that takes typed numbers reads them by the page's language.

## 5. Request headers and `Accept`

| Id | Rule |
| --- | --- |
| F-H1 | A control with `data-header` has its value sent as that request header and left out of the body, when the request goes to the page's own origin. |
| F-H2 | To another origin the value stays in the body and no header is added. |
| F-H3 | A name the browser forbids, an invalid name, `Content-Type` and `Accept` are authoring errors. |
| F-H4 | A `data-header` control with no `name` is a header and nothing else. |
| F-A1 | `data-response` is `html` (the default), `json` or `none` and sets `Accept`. `none` adds `Prefer: return=minimal`. Any other value is an authoring error. |
| F-A2 | No header identifies the library unless the form or the site adds one. |

```html
<input type="hidden" name="csrf_token" value="…" data-header="X-CSRF-Token">
<input type="hidden" name="version" value="&quot;33a64df5&quot;" data-header="If-Match">
```

| `data-response` | `Accept` |
| --- | --- |
| `html` | `text/html, application/problem+json;q=0.9, application/json;q=0.8` |
| `json` | `application/json, application/problem+json` |
| `none` | `application/json, application/problem+json`, with `Prefer: return=minimal` to the page's own origin |

The refused names (F-H3) are `accept`, `accept-charset`, `accept-encoding`, `access-control-request-headers`, `access-control-request-method`, `connection`, `content-length`, `content-type`, `cookie`, `cookie2`, `date`, `dnt`, `expect`, `host`, `keep-alive`, `origin`, `referer`, `set-cookie`, `te`, `trailer`, `transfer-encoding`, `upgrade`, `via`, and any name that starts with `proxy-` or `sec-`.

The header's value is the control's entry in the form data set, so a `formdata` listener that refreshes a token changes the header. A control that submits nothing sends no header: an unchecked box, a disabled field. Only that control's entry leaves the body; another control of the same name keeps its own. The pressed button can carry a header too. Two controls for one header send both values, joined with a comma as HTTP joins them.

The browser drops some headers without saying so: more names than the list below, and some only for some values. Before a header is promoted the browser is asked whether it will send it, and a name or value it would drop, or a value that cannot be a header at all (one with a line break, or a character beyond Latin-1), is an authoring error like a refused name. So a promoted value is never lost between the body and the header.

"To the page's own origin" is about the address the form is sent to. To another origin the value is not promoted and goes in the body, where a browser alone would send it: a token meant for one server does not belong in a form that posts to another.

A back end that tests for `X-Requested-With` opts in (F-A2). One form does it with a header-only field (F-H4), a whole site with one listener (F-V1):

```html
<input type="hidden" data-header="X-Requested-With" value="XMLHttpRequest">
```

```js
document.addEventListener('vb:request', (event) => {
  const { request } = event.detail;
  if (new URL(request.url).origin === location.origin) {
    request.headers.set('X-Requested-With', 'XMLHttpRequest');
  }
});
```

**Without JavaScript:** the value of a named `data-header` control travels in the body. The server reads the header when it is there and the field otherwise. A header-only control sends nothing, so it suits only a header that describes the request.

## 6. Events

| Id | Rule |
| --- | --- |
| F-V1 | `vb:request` fires with `{ form, submitter, request }` when the `Request` is built. A listener may change or replace `request`. Cancelling it stops the submission and releases the form. |
| F-V2 | `vb:response` fires for every submission that was sent, with `{ form, submitter, request, response, outcome, text, data, timedOut }`, after the form is released. `response` is `null` when none arrived, and `timedOut` says whether that was the time limit. Cancelling it means the listener rendered: the coordinator renders nothing, and does nothing more (no state, no redirect, no reset, no `busy` delay). |

Both bubble from the form. `vb:beforesubmit` (`{ form, submitter }`, cancelable) still fires first, once the form is valid. A `vb:request` listener is called before the request is sent and is not waited for: what it does to `detail.request` by the time it returns is what is sent. A listener that needs the body reads `request.clone()`, because a body can be read once. A response body can be read once, so the coordinator reads it and passes it on: `text` is the body, in the encoding the answer names, and `data` is the parsed JSON when the content type is JSON.

`vb:response` fires once everything that watches the sending state has acted on its end: a loading button has its label back, so what a listener does to the button stays. A listener that cancels the event for an accepted outcome owns what acceptance means too: the form is not marked `data-success`, so a saved draft stays until the listener marks the form or clears the draft.

A third event, `vb:rerender`, belongs to the re-render (F-R7, section 10).

## 7. Outcomes

| Id | Rule |
| --- | --- |
| F-O1 | No response (the network failed, or the time limit passed) is `failure`. |
| F-O2 | A followed redirect that ends on a 2xx HTML page is `redirect`, in every mode; so is a 2xx with `Location` and no JSON body when `data-response` is `html`. The page navigates there. A `Location` is followed only to an `http` or `https` address, read against the address that answered. One that names this very page with a fragment loads the page again. |
| F-O3 | With `data-response="html"`, HTML from the page's own origin that contains the form, at any status, or any other 2xx HTML, is `content`: it replaces the form. A 2xx page with nothing in it to show (an empty body, labelled as HTML) is not content: it is `success`. |
| F-O4 | Any other 2xx is `success`. A 205 also resets the form. |
| F-O5 | 400, 409, 412, 422 or 428 with JSON is `invalid`. |
| F-O6 | 401 and 403 are `denied`. |
| F-O7 | 429, and 503 with `Retry-After`, are `busy`: the form can be sent again after the stated delay, at most 60 seconds, or at once when none is given. Until then every submit control of the form is `aria-disabled` and a submit is dropped; a submit that closes a dialog is not dropped, and it leaves the wait and its message as they are, as a reset does. When the wait is over the form says so. |
| F-O8 | Anything else is `failure`. A 4xx shows the server's own words when it sends any, so a 413 shows the limit the server names. A 5xx shows the form's own text. |
| F-O9 | For a redirected response, `content` is tried before `redirect`. |
| F-O10 | A response from another origin is never rendered. Its outcome comes from the status and from JSON. |

A response is classified by the first row that fits:

| # | Response | Outcome |
| --- | --- | --- |
| 1 | Redirected; `data-response="html"`; own origin; HTML that contains the form | `content` |
| 2 | Redirected; 2xx; HTML | `redirect` |
| 3 | Not redirected; `data-response="html"`; 2xx with `Location` and no JSON body | `redirect` |
| 4 | `data-response="html"`; own origin; HTML that contains the form, or 2xx HTML with something in it | `content` |
| 5 | 2xx | `success` |
| 6 | 400, 409, 412, 422 or 428 with a JSON type | `invalid` |
| 7 | 401 or 403 | `denied` |
| 8 | 429, or 503 with `Retry-After` | `busy` |
| 9 | Anything else | `failure` |

`fetch()` cannot report a redirect without following it. A server that redirects after a write therefore answers a `fetch()` with 204 and `Location` (F-Z3), which costs one request and keeps a one-time message. A plain 303 still works: the page it leads to has then been requested once already when the browser navigates to it.

A proxy's HTML error page, or a login page sent with 401, does not contain the form and is not a 2xx, so it is never rendered over what the user entered.

A 2xx with `Location` and a JSON body is data, not a place to go (row 3): a REST 201 names the resource it made, and a form posted to such an endpoint without `data-response="json"` would otherwise take the person to raw JSON.

An answer is read whole, in the encoding it names (a byte order mark, the `charset` of its content type, the page's own `<meta>`, else UTF-8). `application/xhtml+xml` is parsed as XML. An answer that cannot be parsed (XHTML that is not well formed, or a page whose Trusted Types policy keeps script from parsing HTML) is not rendered: its status decides, and the console says so.

## 8. Errors

| Id | Rule |
| --- | --- |
| F-X1 | Problem JSON with an `errors` array of `{ detail, pointer }` is read. |
| F-X2 | A map of name to a message or a list of messages, under `errors`, is read. |
| F-X3 | A key and a control name match when they reduce to the same path without regard to case: `customer[email]`, `customer.email`, `Customer.Email` and `#/customer/email` are one field. |
| F-X4 | A message with no matching control, and the problem's own `detail`, go to the form-level region. No message is dropped. |

The documented format is RFC 9457 problem JSON, and it is what the first-party endpoints send:

```json
{
  "type": "about:blank",
  "title": "Unprocessable Content",
  "status": 422,
  "detail": "The message was not sent.",
  "errors": [
    { "detail": "Enter your name.", "pointer": "#/name" },
    { "detail": "Enter an email address like name@example.com.", "pointer": "#/customer/email" }
  ]
}
```

The map is read because Laravel and ASP.NET send it by default:

```json
{ "errors": { "customer.email": ["That address is taken."], "name": "Enter your name." } }
```

For the form as a whole the reader takes the problem's `detail`; else its `title`, when the problem has a `type` of its own (for `about:blank` the title is only the status phrase); else `message`. An entry of an `errors` list that is plain text (Rails' `errors.full_messages`) is for the form as a whole too. A list of messages for one field is joined with a space. A message is always shown as text.

A message goes to the first place that fits: the `<form-field>` that owns a control of that path; a control of that path that can carry a message, which is then listed in the error summary, or in the form-level region with its label when the form has no summary; the form-level region. When a path matches no control and ends in numbers, the numbers are dropped and it is tried once more, so `#/lists/0` finds the `lists[]` group.

A server's message describes one attempt. It goes when its field is edited, and all of them go at the next submit or a reset, so that the server judges the new attempt and an old message never stops it. Where the browser validates the form before any submit event (`data-submit` without `data-validate`), a message is therefore never made a control's custom validity: it is shown at its field, or in the form-level region with the control marked `aria-invalid`, and the browser has nothing to stop the next attempt with, however that attempt starts. Where the coordinator validates (`data-validate`), a message is the control's custom validity until the coordinator takes it back, which it does before it checks the next attempt.

The same holds for what a server rendered into the page: a `<form-field>` (F-K1), a `fieldset` marked `data-invalid`, a control marked `aria-invalid="true"` outside a field, and a `[data-form-error]` that arrives shown are all about the last attempt. They go at an edit and at the next submit, and the form-level text is not kept as the form's standing text for later failures. Only a group the coordinator judges itself (`data-min-checked`, `data-max-checked`) can stop a submit.

## 9. States, messages and limits

| Id | Rule |
| --- | --- |
| F-S1 | While a request is pending the form has `data-submitting` and `aria-busy="true"`, and further submits are dropped. A submit that closes a dialog is not: the dialog closes, the request goes on, and its outcome is shown in the form. |
| F-S2 | After a failure `data-error` holds the outcome's name: `invalid`, `denied`, `busy` or `failure`. |
| F-S3 | After acceptance the form has `data-success`. An HTML answer is an acceptance when it is a 2xx that no redirect led to, shows no error, and is not a page that asks for a password put where the form was. |
| F-L1 | A request without files is abandoned after 30 seconds; one with files has no limit unless the form sets one. `data-timeout` sets the limit in milliseconds for either; `0` means none, and a value that is not a number leaves the default. |
| F-L2 | After a time limit nothing the user entered is cleared, and the message says that no answer arrived. |

An authoring error (F-M3, F-E2, F-H3, F-A1, or a `data-value-type` that names no type) is shown as a `failure`: nothing is sent, and the console names the element. `method="dialog"` is not one of them: it is handed to the browser (section 1). The encoding is checked whenever the form's own method is not GET.

The form-level text for an outcome is the first of these that exists: the server's own messages, when it answered with a 4xx; the outcome's attribute on the form; what the author wrote in `[data-form-error]`; the default. A 4xx is about the request, and what the server says about it is for the person who made it. A 5xx is the server's own trouble: what it says about that is for its operator, and is not shown (it is in `vb:response`).

| Attribute | Used for | Default |
| --- | --- | --- |
| `data-message-network` | `failure` | Something went wrong. Please try again. |
| `data-message-timeout` | `failure` after the time limit | No answer arrived. What you entered is still here. Try again. |
| `data-message-too-large` | `failure` with 413 and no `detail` | This is too large to send. Remove or shrink an attachment, then try again. |
| `data-message-denied` | `denied` | This was refused. You may need to sign in again. |
| `data-message-busy` | `busy` | The server is busy. Wait a moment, then try again. |
| `data-message-retry` | the end of a `busy` delay, in place of the text above | You can try again now. |
| `data-message-rejected` | `invalid` with no message in it | This was not accepted. Check what you entered and try again. |
| `data-message-sending` | announced after one second | Sending… |
| `data-message-success` | `success` with no `[data-form-success]` | Sent. Thank you. |
| `data-message-value-type` | a value that does not fit its `data-value-type` | Enter a valid value. |

The client cannot tell whether a server acted on a request it stopped waiting for. A server that must not act twice reads an `Idempotency-Key`, which a form can send from a server-rendered value (F-H1). A response meant as a download stays on `data-submit="native"`.

## 10. The re-render

| Id | Rule |
| --- | --- |
| F-R1 | When the response has an element with the form's `id`, that element replaces the form. |
| F-R2 | Otherwise, for a 2xx, the content of the response's `<main>`, or of its `<body>` when it has no `<main>`, replaces the form. |
| F-R3 | A response that is not a 2xx and does not contain the form is not rendered. |
| F-R4 | The HTML is inserted as it is, without the sanitiser. Its `<script>` elements are taken out and do not run. What it holds in `<noscript>` stays text, as in any page where script runs. |
| F-R5 | Focus then goes to the visible error summary; failing that the first control with `aria-invalid="true"`; failing that an element with `autofocus`; failing that the first heading or status region that says something; failing that the first element that arrived, or its first control when that element is a form. Focus is moved only from the form that went or from nowhere: when the user has gone on to something else, what arrived is announced instead. |
| F-R6 | After a refusal a file input that had files keeps them in the new form, each in the input that stands where its own stood among those of its name. A refusal is a status that is not a 2xx, or an answer that shows an error. After an acceptance the new form starts without them: files the server has taken are not offered to it again. |
| F-R7 | After the replacement `vb:rerender` fires on what arrived (the form that took the place, else the first element), bubbling and not cancelable, with `{ form, replacement, response }`: the form that went, the form that took its place or `null`, and the response. |
| F-K1 | A `<form-field data-invalid>` with text in its error output, as a server renders it, shows that text as the server's message for the value sent. It goes when the user edits the field or submits again. It is not the field's message for other errors, and it never stops a submit. |

Rule F-R1 works when the server returns the whole page, so a server written for no script needs no change: it re-renders the page with its errors and the form finds itself in it. Nothing renders a whole document in place.

The HTML is the application's own (F-O10), which is why it is not sanitised (F-R4): an event handler attribute or a frame in it works as it would in a page, and a script inside a `<template>` runs when the page stamps the template.

**Taken, or refused.** The status is not all an answer says. The form that is replaced is marked `data-success` first, so that a saved draft is cleared, only when the answer reads as the server having taken the data (F-S3): a 2xx, reached by no redirect, that shows no error, and that is not a page asking for a password put where the form was. An answer shows an error when what arrives has a control or a field marked invalid (`aria-invalid="true"`, `data-invalid`), a summary that lists errors, or a `[data-form-error]` that is shown: many frameworks render an invalid form again with a 200, and such an answer is a refusal (F-R6). A page that asks for a password and does not hold the form is how a server whose session has ended often answers; it is rendered, or navigated to after a redirect, and the draft is kept for when the user comes back.

A refusal that brings the form back and says nothing (no error shown, and no alert or status with text in what arrived) does not end in silence: the form that arrives shows its form-level region with the text for what the status means, `data-error` names it, and focus goes there.

**Addresses.** A form that arrives posts where it would in a page loaded from the answer: a missing `action` is the address that answered, and a relative `action` or `formaction` is read against that address, or against the answer's own `<base href>`. Other addresses in what arrives (links, images) are read against the page's address.

**What went with the old form.** A listener or a widget attached to the form that went is gone with it; one attached to the document still hears the new form. `vb:rerender` (F-R7) is where page code attaches things again, and where bot protection hands what it learned about the person to the form that arrives. Draft autosave does not put an older draft back over the form the server rendered for the data it was sent, and only over that form: another form in the page keeps its own draft.

A server renders an error with the markup the client produces:

```html
<form id="profile" action="/profile" method="post" data-validate data-submit="fetch">
  <section data-form-summary role="alert" tabindex="-1">
    <h2 data-summary-heading>Please fix 1 error:</h2>
    <ul data-summary-list><li><a href="#name">Name: Enter your name.</a></li></ul>
  </section>
  <form-field data-invalid>
    <label for="name">Name</label>
    <input id="name" name="name" aria-invalid="true" aria-describedby="name-error">
    <output id="name-error" class="error" for="name">Enter your name.</output>
  </form-field>
  …
</form>
```

A summary the server rendered stays as the server wrote it until the next submit.

**Without JavaScript:** the browser loads the page the server sent. That is the same page.

## 11. The server

| Id | Rule |
| --- | --- |
| F-Z1 | A server reads the same data as urlencoded, multipart or JSON, and from the query for GET and DELETE. It treats a POST with `_method` as that method. |
| F-Z2 | It refuses an unsafe request from another site (`Sec-Fetch-Site`, then `Origin`). |
| F-Z3 | After a successful write it answers a navigation with 303 and a `fetch()` with 204 and `Location`. |
| F-Z4 | For invalid data it answers 422: a page for a client that accepts HTML, problem JSON otherwise. |
| F-Z5 | It trusts no method, type or value because the client sent it: `_method` counts on a POST only. |

`functions/_lib/go/form.js` implements these on the Fetch API `Request` and `Response`, and the starter kits carry a copy:

| Function | Does |
| --- | --- |
| `readForm(request, { limit, maxFields })` | Reads any encoding into one structure by the rules of section 3, within a byte limit (1 MB) and a field limit (1000), and applies `_method` (F-Z1, F-Z5) |
| `guard(request, env)` | The cross-site check (F-Z2), in `guard.js` |
| `seeOther(request, url)` | 303 for a navigation, 204 with `Location` for a `fetch()` (F-Z3) |
| `donePath(value, name)` | A configured page to send the visitor to, when it is a path on this site (one leading `/`, no `//`, `/\`, white space or control character); else null, and a line in the log. A character outside ASCII is returned as its UTF-8 escapes, the form a `Location` header takes |
| `invalid(request, problem, { render, text })` | 422: the page `render` returns, a generated page for a navigation, or problem JSON (F-Z4) |
| `refuse(request, status, detail, headers, { text })` | A generated page for a navigation, problem JSON otherwise |
| `page(status, { title, messages, onward, text })` | The generated page, for an endpoint that has none to redirect to. `onward` is an address a page that confirms links to. `text` gives its own sentences (`title`, `back`, `again`, `onward`, `lang`) for a site that is not in English |
| `sameOriginReferer(request)` | The page a form was posted from, when it is one of this site's own: the address for `onward`, and for the link back on a page that reports errors. Another site's address is never returned |

F-Z2 in detail: a safe method passes. An unsafe request passes when `Sec-Fetch-Site` is `same-origin` or `none`, and is refused when it is `same-site` or `cross-site` unless its origin is on a configured list, which is empty by default. When the header is absent, the host in `Origin` is compared with the request's own. When both are absent the request does not come from a browser, and passes.

F-Z3 and F-Z4 turn on whether the browser is navigating to the answer or a script is reading it. `Sec-Fetch-Mode: navigate` says so. A browser leaves that header out on plain http at a name that is not the machine itself, and older ones never send it; then `Accept` decides: a navigation accepts HTML and never asks for JSON by name, and a script that follows this contract always names problem JSON (F-A1).

Field names are a few bytes each and could ask for far more than was sent, so `readForm` holds a request to two limits: at most 1000 fields (`maxFields`; 413 past it), and at most 10,000 places left empty in lists by indices that skip ahead (400 past it). A form with dense lists never meets the second.

What `readForm` returns is what the client chose to send. A handler reads the fields it knows by name and checks each one's type: a field it expects as text may be a list or an object.

A handler also checks the method it was reached by, and the method `readForm` reports. The cross-site check lets a safe method pass, and `readForm` reads a GET's fields from its address, so a handler wired to every method would write for an image tag on another site. The library's own form handlers answer anything but a POST, a POST with `_method` included, with 405 and `Allow: POST`.

A static site has no template to re-render. For a navigation it answers an invalid post with a small generated page that lists the errors, and a valid one with a 303 to a page named in its own configuration, never by a field in the request.

Never a 301 or 302 after a write: `fetch()` repeats a PUT, a PATCH or a DELETE against the redirect target, a PUT and a PATCH with their body.

**What the status has to say.** A refusal is not a 2xx (F-Z4), and a page that asks the user to sign in is a 401 or the end of a redirect, never a 200 in answer to the post. Fetch mode puts a 2xx page that does not hold the form where the form was, so a sign-in page sent with a 200 takes the place of what the user typed. The client softens two common cases (a form that comes back showing an error is read as refused, and a page with a password field does not clear a draft), but it cannot know what a 200 meant.

## Where this differs from the design document

The design document left some points to the builder, and the work narrowed others. These are the ones a reader of that document would not expect:

- An index above 999, or a path of more than 8 segments, makes a name a literal key (F-N3). The design set no limit.
- JSON values come from the form data set, not from the controls' properties (F-J12), so that a `formdata` listener counts.
- `data-value-type` is checked whatever the encoding (F-J9).
- A name ending `[]` gives an array for any control, a custom element included, not only for checkboxes (F-J5, F-J8).
- Only text a person typed is read with the page's locale. A number written another common way is read when it can mean only one thing, and one that could mean two is refused (F-J13). A whole number must fit a JSON number exactly.
- A custom element with `multiple` is always an array, and a hidden input may stand beside a radio group as well as a checkbox (F-J8, F-J11).
- `method="dialog"` is handed to the browser; the design did not mention it.
- The server helper refuses a form with more than 1000 fields, and names that would leave more than 10,000 places empty in lists. The design set no limit.
- Without `Sec-Fetch-Mode`, the server takes a request that names JSON in `Accept` for a script (F-Z3, F-Z4). The plan had every client that accepts HTML down as a navigation.
- `Content-Type` and `Accept` cannot be promoted headers (F-H3).
- HTML is rendered only with `data-response="html"` (F-O3). The design's table had no such condition.
- The `redirect` row applies only to a redirect that ends on a 2xx HTML page, and `content` is tried first (F-O2, F-O9). The design's amendment of 2026-12-04 says why.
- A `busy` delay is at most 60 seconds (F-O7).
- A problem's `title` is shown only when the problem has a `type` of its own (section 8).
- A fragment and a full page are told apart by one rule: the content of `<main>`, else of `<body>` (F-R2).
- A 2xx answer labelled as HTML with nothing in it is `success`, not `content` (F-O3). A server that answers a post with "200 OK" and no body often labels it `text/html`, and the form would otherwise be replaced by nothing.
- Files go to the re-rendered form only after a refusal (F-R6). The design carried them over in every case, which would offer an accepted upload to the server again.
- A re-render ends with focus on the first element that arrived when nothing in F-R5's list is there, and `<noscript>` content stays text (F-R4, F-R5). The design did not say.
- A request with a file has no time limit unless `data-timeout` sets one (F-L1). A submit that closes a dialog is not held back by a `busy` delay or by a pending request, and ends neither (F-O7, F-S1).
- A message the server rendered into a `<form-field>` is not made the control's custom validity (F-K1), and where the browser validates the form no message from an answer is (section 8): a message about the last attempt never stops the next.
- The server's own words are shown for a 4xx only (section 9). The design named the 413 alone; a 5xx's `detail` is for its operator.
- A 2xx with `Location` and a JSON body is `success` (F-O2), and a `Location` is followed only to an `http` or `https` address.
- Acceptance is read from more than the status (F-S3, F-R6): an answer that shows an error is a refusal, and a page that asks for a password in the form's place clears no draft. The design read a 2xx as acceptance.
- A refusal that brings the form back and says nothing is said by the form (section 10). The design's section 6 says no outcome ends silently.
- There is a fourth event, `vb:rerender` (F-R7). The design named three; it did not say what becomes of what was attached to the form that goes.
- A form that arrives has its `action` and `formaction` read against the address that answered (section 10). The design did not say; ground rule 3 does.
- An answer is read in the encoding it names, and XHTML is parsed as XML (section 7).
- A summary the server rendered is left as it is until the next submit. The form's own summary is kept current as fields change; the server's is the server's account of the last attempt.
- A server answers a `fetch()` with 204 and `Location`, not 200 (F-Z3).
