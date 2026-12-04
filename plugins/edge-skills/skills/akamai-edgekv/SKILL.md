---
name: akamai-edgekv
description: |
  Specialist skill for building EdgeWorker integrations with Akamai EdgeKV and managing
  EdgeKV data, namespaces, groups, and tokens. Use this skill when
  a user mentions EdgeKV, EKV, EdgeKV namespaces, groups, items, access tokens, or storing
  EdgeWorker configuration and data in EdgeKV. Route EdgeWorker lifecycle and request/response
  behavior to akamai-edgeworkers, and use both skills when the task spans them.
---

# Akamai EdgeKV Specialist

EdgeKV is a distributed key-value store accessed by EdgeWorkers. This skill covers two related
workflows:

- **Data-plane integration:** generate and test EdgeWorker code that reads or writes EdgeKV.
- **Control-plane management:** check EdgeKV initialization status and manage namespaces, items in
  existing groups, and tokens.

EdgeKV is not a replacement for EdgeWorkers. The EdgeWorker owns request and response behavior;
it retrieves values from EdgeKV and uses them to drive that behavior.

This skill targets the EdgeKV. Use current [EdgeKV documentation](https://techdocs.akamai.com/edgekv/docs)
as the source of truth when behavior or availability has changed. Do not invent platform limits
or promise production-fidelity local execution.

## Interview

Ask one question at a time and skip information the user already provided.

1. Identify whether the user needs EdgeKV code integration, database management, or both.
2. Capture the business goal, and whether an existing EdgeWorker or property is involved.
3. For runtime integration, capture the namespace, group, key format, value format, read/write
   behavior, expected missing-key behavior, and failure fallback.
4. For management, capture the namespace, group, item, token, and requested operation. Management
  workflows are limited to staging; do not ask for or offer production operations.
5. On the first management request in a session, request the `.edgerc` section and optional account
  switch key, then validate that the account and contract permit the requested EdgeKV operation.
  Do not ask for credentials in chat or print credential contents. When asking for the `.edgerc`
  section, tell the user that setup instructions are at
  <https://techdocs.akamai.com/developer/docs/edgegrid>.
6. Confirm acceptance criteria, including consistency delays, asynchronous operations, and the
   effect of the change on any EdgeWorker using the data.

### Required User Configuration

Before generating EdgeKV usage code or running a targeted management operation, ask the user for
every missing configuration decision required by that operation. Reuse information the user already
provided; ask separate, open-ended questions, one at a time, without prefilled choices or bundling
decisions with other behavior. A bundled "Use defaults" approval does not count. Require the exact
namespace and group, item keys (or the
key-derivation rule for dynamic keys), and value format or schema for integration. For writes, also
require the exact values or the user-confirmed source and transformation that produced them. For
read-only integration, ask for the expected stored-value schema, not replacement values.

Never choose these details yourself or adopt names, keys, schemas, or values from examples,
templates, defaults, discovered resources, or existing code without explicit user confirmation.
Suggestions are proposals only until the user confirms them. Do not use placeholders to bypass
missing decisions. Missing configuration blocks usage-code generation and targeted operations;
ask the user before proceeding. Listing resources to help the user choose remains allowed.

## Control-Plane Workflows

Use the EdgeKV MCP tools available in the current session for control-plane operations. Before
making a request, inspect the selected tool's documented arguments and supported operations; do
not assume every EdgeKV MCP tool is available. If no suitable EdgeKV MCP tool is available, explain
that you cannot perform the operation in this session and refer the user to the
[Akamai CLI documentation for EdgeKV](https://techdocs.akamai.com/edgekv/docs/akamai-cli) to run it
themselves. Do not assume a local management script exists.

For tools that use EdgeGrid credentials, the user must already have an authorized Akamai
`.edgerc` file (default `~/.edgerc`). If they have none, point them to the setup guide at
<https://techdocs.akamai.com/developer/docs/edgegrid>. Ask which section to use and pass it as the
`section` argument on each tool call (omit it to use the configured default), and request an
account switch key only when the account context requires it. Never ask the user to paste credentials into chat or
print the contents of `.edgerc`.

Never infer namespace, group, item, token, expiry, permissions, or account context.

### Staging-only safety boundary

Management workflows are limited to staging. Never request, suggest, or attempt a production
operation. Explicitly select staging for network-scoped operations and deny production access
when creating tokens. Do not initialize accounts because initialization is account-wide and
cannot satisfy the staging-only boundary.

Every mutation through an EdgeKV MCP tool requires explicit user approval for the exact operation
and target. Use the tool's confirmation mechanism after approval. Approval for one mutation does
not carry over to another.

### Item overwrite protection

Item writes are upserts, and an overwritten value cannot be recovered. Before every
`writeEdgeKVItem` call, read the target item first with `getEdgeKVItem` (same staging network,
namespace, group, and key):

1. Only an explicit HTTP 404 (not found) from `getEdgeKVItem` means "not found"; treat every
   other status or error as a read failure (step 4). EdgeKV reads are eventually consistent and
   can lag by up to 10 seconds, so a 404 may hide a recently written key and is inconclusive on
   its own. Ask the user whether this key was written or changed recently. If so, or if they
   are unsure, wait at least 10 seconds and re-read. Only if the re-read also returns 404 and
   the user confirms no recent writes, tell the user the write appears to create a new key
   (noting that this cannot be fully guaranteed), then proceed to the normal approval step.
   If a re-read returns a value, continue with step 2. If the user cannot confirm, do not
   write.
2. If the item exists and has a value, show the user the full current value (format it
   readably; if it is very large, show it in full or save it to a local file at the user's
   request rather than silently truncating). State plainly that the write will overwrite it
   permanently and the old value will be lost. Show the old value alongside the new value.
3. Request explicit approval for the overwrite after the user has seen the old value. Approval
   given before the old value was shown does not count. If the user wants to keep the old value,
   offer to save it to a local file first.
4. If the read fails for any reason other than an explicit 404 (permissions, timeout, service
   error, unexpected status), fail closed: do not write. Report the failure and ask the user
   how to proceed.

Never skip this check for batch or repeated writes; repeat it for each key.

### Item deletion protection

A deleted item's value cannot be recovered. Before every `deleteEdgeKVItem` call, read the
target item first with `getEdgeKVItem` (same staging network, namespace, group, and key):

1. Only an explicit HTTP 404 (not found) from `getEdgeKVItem` means "not found"; treat every
   other status or error as a read failure (step 4). Reads can lag by up to 10 seconds, so a
   404 may hide a recently written key. Do not call `deleteEdgeKVItem` on a 404. If the user
   says the key was written recently, wait at least 10 seconds and re-read; if it then
   returns a value, continue with step 2. Otherwise tell the user the item appears not to
   exist (this may be propagation delay) and stop.
2. If the item exists, show the user the full current value (format it readably; if it is very
   large, show it in full or save it to a local file at the user's request rather than silently
   truncating). State plainly that the deletion is permanent and the value will be lost.
3. Request explicit approval for the deletion after the user has seen the value. Approval given
   before the value was shown does not count. If the user wants to keep the value, offer to save
   it to a local file first.
4. If the read fails for any reason other than an explicit 404 (permissions, timeout, service
   error, unexpected status), fail closed: do not delete. Report the failure and ask the user
   how to proceed.

Never skip this check for batch or repeated deletions; repeat it for each key.

### Consistency and destructive operations

Item writes store string values as text and object values as JSON. Reads and
item deletion are eventually consistent, so verify with the appropriate status or follow-up read
without claiming that propagation is immediate. Namespace deletion is asynchronous, and token
activation may also be asynchronous.

Before a destructive operation, explain its effect and require explicit confirmation. Verify that
an available EdgeKV MCP tool supports the requested operation before offering to execute it.

### Access-group boundary

This skill does not create, inspect, or modify groups; item operations require an
existing group. Access-group creation or setup is out of scope because it belongs to the
Akamai Control Center workflow. When asked to manage groups, explain this boundary and link to the
relevant [EdgeKV access-control documentation](https://techdocs.akamai.com/edgekv/docs).

## EdgeWorker Integration

Before generating or editing any EdgeWorker code that uses EdgeKV, prepare its runtime files in
this order. The assistant running this skill owns helper acquisition; do not ask the user to
supply the public helper.

1. Resolve the runtime module locations. For a new project, place `edgekv.js` and
  `edgekv_tokens.js` beside `main.js` or `main.ts` under `src/`. For an existing project, preserve
  its layout and imports; the token file must be beside the helper because the helper imports
  `./edgekv_tokens.js` relative to itself.
2. If `edgekv.js` is missing, download the official helper to a temporary file from this
  commit-pinned raw URL:
  `https://raw.githubusercontent.com/akamai/edgeworkers-examples/7f81d9ce989c785e8c189460de45705855059b05/edgekv/lib/edgekv.js`
  (helper version 0.6.3). Do this even when the token file is missing. Compute SHA-256 over the
  exact downloaded bytes and require this digest:
  `a53319a4c773db9962485a69a85d3edc54498545eef7eec087a1f1b809dffd9c`.
  Only after the digest matches, confirm the file contains JavaScript exporting `EdgeKV`, not an
  HTML page or error response, then place it at the resolved location while preserving the
  upstream license notice. Do not fabricate the helper or overwrite an existing copy. If download,
  checksum, or content validation fails, discard the temporary file, report the URL, target path,
  expected and actual digest when available, and failure, then stop integration rather than
  leaving an unresolved import or claiming completion. Never accept the helper based only on its
  export or content checks.
3. Check for `edgekv_tokens.js` beside the helper. If it is missing, stop EdgeKV usage-code
  generation and ask: "I do not see `edgekv_tokens.js` beside the helper. Please provide the
  local path to that file; do not paste token contents into chat." Use the user-supplied local
  file at the required location without printing its contents or overwriting an existing token
  file. Never fabricate token definitions or commit token files to version control.
4. Confirm both runtime files are present and that the entry point's helper import and the
  helper's token import resolve. Do not generate EdgeKV usage code until the required namespace
  token definitions are available. A missing token blocks integration, not public-helper
  acquisition.

When generating an EdgeWorker that uses EdgeKV:

- Import `EdgeKV` from the local helper using the project's relative path. For the new-project
  layout above, use `./edgekv.js`. The helper imports the accompanying `edgekv_tokens.js` itself;
  application code does not need a separate token import. Include both files in the deployed
  bundle with their relative locations preserved. Example from `src/main.js` or `src/main.ts`:

  ```js
  import { EdgeKV } from './edgekv.js';

  const edgekv = new EdgeKV({ namespace: 'my_namespace', group: 'my_group' });
  ```

- Use the EdgeKV JavaScript helper documented in [the EdgeKV API reference](https://techdocs.akamai.com/edgeworkers/docs/edgekv-api).
- Ensure the namespace, group, permissions, and token are provisioned before relying on the code.
- Keep the EdgeKV client at module scope when appropriate and use asynchronous handlers.
- Define behavior for missing keys, malformed values, permission errors, timeouts, and service
  failures. A missing configuration value should have a deliberate fallback, not an accidental
  exception.
- Normalize request-derived keys and avoid unbounded or sensitive key material.
- Never store passwords, private keys, API credentials, or other secrets in EdgeKV. Use the
  appropriate secret configuration mechanism or a secured service.
- Keep reads small and avoid unnecessary repeated lookups in a single request.

EdgeKV actions use EdgeWorker subrequests. Generate unit tests with the
[EdgeWorkers unittest framework](https://github.com/akamai/edgeworkers-unittest) and provide
subrequest mock parameters for each read or write path. Tests run locally with Node.js, but they
do not provide access to production EdgeKV data or a local server that reproduces the Akamai
edge request/response stages.

For request/response handlers, bundling, EdgeWorker IDs, versions, activation, rollback, and
Property Manager behavior, defer to `akamai-edgeworkers`. For heavier application logic, database
connections, or AI inference, defer to `akamai-functions`.

## Boundaries

Do not claim support for:

- Access-group creation or setup
- CDN Property Manager creation or behavior manipulation
- Akamai account, contract, or access-management administration
- Iteration against production EdgeKV data from local tests
- EdgeWorker FlexComp, SubWorkers, or customer log retrieval
- Success metrics, token-math metrics, or other unimplemented product analytics
- Functions onboarding, CI/CD setup, managed database provisioning, or unsupported triggers

When one of these is requested, provide a short explanation and point to current Akamai
documentation rather than simulating the workflow.

## References

- [EdgeKV documentation](https://techdocs.akamai.com/edgekv/docs)
- [EdgeKV helper methods](https://techdocs.akamai.com/edgekv/docs/library-helper-methods)
- [EdgeKV CLI](https://techdocs.akamai.com/edgekv/docs/akamai-cli)
- [EdgeWorkers EdgeKV API](https://techdocs.akamai.com/edgeworkers/docs/edgekv-api)
- [EdgeWorkers unittest framework](https://github.com/akamai/edgeworkers-unittest)