# TechDocs Clarifications

<!-- Docs:
https://techdocs.akamai.com/edgeworkers/docs/request-object
https://techdocs.akamai.com/edgeworkers/docs/response-object
https://techdocs.akamai.com/edgeworkers/docs/response-orchestration
https://techdocs.akamai.com/edgeworkers/docs/crypto
https://techdocs.akamai.com/edgeworkers/docs/device-object
-->

## Applies When

Use this guide whenever the skill recommends or confirms event handlers for an EdgeWorker, when the user
mentions cryptography or the `crypto` module, or whenever retrieved Akamai TechDocs content leaves the choice between handlers open. Where this
file is more specific than TechDocs, follow this file.

## Overview

Rules that clarify or narrow what TechDocs permits. They do not replace TechDocs; use TechDocs
for API signatures and behavior.

## Handler Selection

Always prefer the event handler that maps to the earliest execution stage that can satisfy the
requirement.

- Prefer `onClientRequest` with `request.respondWith()` over `responseProvider` when the
  EdgeWorker only needs to generate a response without contacting the origin or using cached content.
- Use `responseProvider` only when the user needs a manipulation that is available only in
  `responseProvider`, as described in the response orchestration documentation.
- When recommending `responseProvider`, name the specific required capability that earlier
  handlers lack, and state it in the handler recommendation presented to the user.
<!-- TODO: list the capabilities that are exclusive to responseProvider once confirmed from
     the response orchestration documentation. Do not infer them. -->

## Response Body Modification

The Response Object exposes only `status` and the header methods. It has **no `body` property**, so
`response.body = ...` and similar assignments in `onOriginResponse` or `onClientResponse` have no
effect at runtime. Never generate them.

- To **replace** the whole response with a new body, call `request.respondWith(status, headers, body)`.
  It is available in `onClientRequest`, `onOriginRequest`, `onOriginResponse` and `onClientResponse`;
  it terminates normal flow and bypasses any `response` changes. `body` is limited to 16,384 characters.
- To **rewrite or transform the origin body** (for example streaming find-and-replace), do not use
  `onOriginResponse` or `onClientResponse`. Use `responseProvider`, which can fetch the origin
  content and return a modified stream. Take the API from the response orchestration documentation.
- `onOriginResponse` and `onClientResponse` may change only the status and headers.

## Device Detection

For device-based logic (mobile, tablet, desktop routing, variants, redirects), use the Device Object
on the request: `request.device.isMobile`, `request.device.isTablet`, and the other `request.device`
properties from the EdgeWorkers Device Object documentation. **Never** classify devices by reading
`request.getHeader('User-Agent')` and applying regexes or token matching; it is less accurate and
duplicates what the platform provides. Read `User-Agent` only when the task explicitly needs the raw
string (for example logging or forwarding it).

- Do not invent `request.device` properties. Take the full property list from the documentation.
- Treat device properties as possibly unset and handle that case explicitly.

## Invariants

- All event handlers MUST be declared `async` or otherwise return a Promise.

## Crypto Module

When the user mentions the `crypto` module or cryptographic operations, use the EdgeWorkers
native `crypto` module, not the Node.js `crypto` module
(https://nodejs.org/api/crypto.html). Take its API from the EdgeWorkers crypto documentation.

## See Also

- https://techdocs.akamai.com/edgeworkers/docs/crypto
- https://techdocs.akamai.com/edgeworkers/docs/request-object
- https://techdocs.akamai.com/edgeworkers/docs/response-orchestration
- https://techdocs.akamai.com/edgeworkers/docs/response-object
