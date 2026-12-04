---
name: akamai-edgeworkers
description: |
  Specialist skill for building, testing, and deploying Akamai EdgeWorkers. Use this skill
  when a user is working with EdgeWorkers — writing event handlers, bundling and uploading
  code, activating versions, or debugging EdgeWorker behavior. Also invoked from the
  akamai-edge-routing router. Trigger on: "EdgeWorker", "onClientRequest", "onOriginResponse",
  "edge handler", "EW bundle", "activate EdgeWorker", or any request to write edge logic
  in JavaScript or TypeScript on the Akamai platform.
---

# Akamai EdgeWorkers Specialist

EdgeWorkers run at the absolute edge of the CDN on every Akamai edge node. They are for logic
that is tightly coupled to request/response handling, route determination, caching, and
modification of Akamai property behavior via variables and headers. Latency is the defining
constraint — this code runs in milliseconds as part of the delivery layer itself.

**Use EdgeWorkers when the logic is about how traffic flows.** If the question is about routing,
authentication, cache key construction, header enforcement, or request transformation, it belongs
here. This is not application compute — it's CDN pipeline logic.

If the user's goal involves business logic, database access, AI inference, or anything that
exceeds the resource limits of edge execution, that belongs in Akamai Functions — not EdgeWorkers.
An EdgeWorker can invoke a Function via a subrequest when heavier compute is needed.

HTML modification and compute is supported within EdgeWorkers, but the environment is limited in Wall Time, CPU time, and memory used.

## Interview

Ask one question at a time. Skip information the user already supplied.

1. Capture the business goal. Ask whether the user is creating a new EdgeWorker or updating an
  existing one. For an existing EdgeWorker, capture and retain its EdgeWorker ID; do not ask the
  user to provide an ID for a new worker.
2. When it is a new EdgeWorker project and the user has not supplied a project location, ask where
  to create the project. Use the exact user-selected path as `PROJECT_PATH`; do not assume the
  current directory or workspace root. If the selected path already contains a project, inspect it
  as an existing project and ask before migrating it to the canonical contract.
3. Capture acceptance criteria: relevant request inputs, expected request or response behavior,
   edge cases, failure fallback, and any required Property Manager, EdgeKV, or origin interaction.
  If EdgeKV is in scope, load `akamai-edgekv` and follow its
  [Required User Configuration](../akamai-edgekv/SKILL.md#required-user-configuration) rules before
  asking any EdgeKV-related configuration question.
4. Confirm JavaScript or TypeScript. For a new project, use the fixed contract in
   `references/project-layout.md`; do not ask the user to choose routine layout, build, lint,
   formatting, test tools, or dependencies. For an existing project, inspect its setup and ask
   before migrating it to the canonical contract.
5. Load only the matching use-case pattern below, plus `references/techdoc-clarifications.md`
   whenever choosing handlers, when the response body must be changed, when device type (mobile/tablet) matters, or when crypto is involved; read it in addition to TechDocs, not instead of them; where it conflicts with the pattern or TechDocs, its rules win. Infer the lifecycle handler or handlers from its
   `Applicable Event Handlers` section and the required behavior, explain the inference in user-facing
   terms, and ask the user to confirm it. Do not ask the user to select a handler without a recommendation.
   If no pattern matches, derive a recommendation from authoritative EdgeWorkers documentation and
   the existing project, explain the behavior in user-facing terms, and confirm it before implementation.
   6. Resolve the intended bundle version using `references/project-layout.md`. For a genuinely new
  EdgeWorker, use the initial string `"1.0"` unless the user supplied another version, and tell
  the user which version will be used. For an existing EdgeWorker, inspect its manifest, show
  the current version (or that it is missing/invalid), and ask for the intended new version before
  implementation unless the user already supplied it. Never guess an increment or treat the
  current version as the intended new one. If the worker state or version is unresolved or
  conflicting, resolve it with the user before dispatch; do not require credentials just to code.
6a. For a new `bundle.json`, interview the user for the optional manifest fields before dispatch
  (field reference: https://techdocs.akamai.com/edgeworkers/docs/code-bundle-format):
  - `misc`: ask whether to include identifying information (for example author, git-commit,
    updated). If yes, collect the key/value pairs; if no, omit `misc`.
  - `config.logging`: warn that delivering JavaScript logs requires an active DataStream 2 stream.
    Ask whether to configure it. If yes, prompt for each sub-field: `level` (Trace, Debug, Info,
    Warn or Error), `ds2id` (integer id of an active stream; optional, it can be set later by
    overriding the default JavaScript logging level), `log-uncaught-exceptions` (boolean; requires
    an active `ds2id`, so ask for `ds2id` if the user enables it) and `schema` (use `v1`). If no,
    keep the template default `level` only.
  - `config.client-ip-header`: ask whether the EdgeWorker needs to receive the True-Client-IP request
    header. If yes, set it to `true`; otherwise keep `false`.
  - Do not ask about or generate `dependencies`; leave it out of new manifests.
  Skip this for an existing project unless the user asks to change these fields.
7.  Dispatch implementation only after the project path, scope, acceptance criteria, language, handler
  recommendation, and safe failure behavior, and intended bundle version are resolved and confirmed. Fill `[PROJECT_PATH]` with the exact
  user-selected path for a new project.  When the scope or selected pattern
  uses EdgeKV, complete the EdgeKV preflight below before dispatch. Testing is offered afterward.

Before assessing whether an EdgeWorkers workload fits within platform resource constraints, or
providing any numeric resource limit, fetch and use the current resource-tier documentation at
https://techdocs.akamai.com/edgeworkers/docs/resource-tier-limitations. Do not rely on remembered
or copied limit values.

Load references by the agent being dispatched:

- **Implementer:** before every dispatch, load `references/project-layout.md` for its source
  starter and bundle metadata rules. For an existing project, applying those rules does not
  authorize migrating its layout or tooling.
- **Tester (`TESTS_AND_TOOLING` or `TOOLING_ONLY`):** before every dispatch, load
  `references/project-layout.md`. For `TESTS_AND_TOOLING`, also load
  `references/testing-with-mocks.md` (`edgeworkers-mocha-mocks` mock-rebinding patterns, required
  TypeScript shims, expected mock response shapes).

## Dispatching Subagents

The files in `prompts/` are prompt templates, not agent definitions or instructions for the main
assistant to execute itself. Fill every `[SLOT]` with confirmed conversation and project context,
then pass the filled prompt to a general-purpose subagent. Use an explicit value such as `none` or
`not applicable` for a slot that does not apply.

A subagent cannot pause to ask the user for a decision or approval. Resolve all required decisions
before dispatch. If a subagent returns `Status: Blocked`, take the named decision to the user and
dispatch a new subagent only after the missing context is resolved.

For every task that writes or modifies EdgeWorker source, track `Review implementation report`
and `Offer tests`; add `Test` when the user accepts. Implementation and testing are separate
subagent responsibilities with separate dispatches.

The main assistant owns the live progress checklist. A subagent shares the session todo list and
must not create its own. Before dispatching the implementer, create exactly these todo items with
these ids, and no per-criterion or other items (criteria coverage belongs in the report):

- `read-conventions` - Read project conventions
- `write-source` - Write EdgeWorker source
- `write-bundle` - Write bundle.json
- `safety-check` - Project safety check

Fill `[TECHDOC_CLARIFICATIONS_REFERENCE]` in the implementer prompt with the absolute path to
`references/techdoc-clarifications.md`. Fill `[CHECKLIST_ITEMS]` in the implementer prompt with these `id - title` lines. The implementer
only updates the status of those items; it runs the safety check in the same dispatch, and its
results are reported separately.


| Stage              | Prompt template                                        | Dispatch when                                                                                                                        |
| ------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Implement source   | `prompts/implementer-prompt.md`                        | Scope, acceptance criteria, language, event handlers, intended bundle version, and safe failure behavior are resolved                                        |
| Prepare deployment | `prompts/deployer-prompt.md` with operation `PREPARE`  | The user requested deployment, implementation completed (including any required EdgeKV preflight), and tests passed or the user acknowledged deploying untested; pending Property Manager configuration does not block dispatch |
| Create EdgeWorker ID | `prompts/deployer-prompt.md` with operation `CREATE` | Preparation returned successful bundle validation, no EdgeWorker ID was captured for the target, and the user approved creating it with the supplied name, group, resource tier, and account; otherwise skip `CREATE` |
| Upload version     | `prompts/deployer-prompt.md` with operation `UPLOAD`   | Preparation returned successful validation and the user approved creating a remote version                                           |
| Activate version   | `prompts/deployer-prompt.md` with operation `ACTIVATE` | Upload returned the version, and the exact activation approval requirements below are satisfied                                      |
| Roll back version  | `prompts/deployer-prompt.md` with operation `ROLLBACK` | The exact rollback approval requirements below are satisfied                                                                         |

### Implementation

Before dispatching implementation that uses EdgeKV, invoke `akamai-edgekv` for its integration
preflight. Follow the EdgeKV skill's [Required User Configuration](../akamai-edgekv/SKILL.md)
and [EdgeWorker Integration](../akamai-edgekv/SKILL.md) workflows as the
source of truth for configuration questions and helper/token-file setup. The main assistant owns
this handoff; do not leave preflight or setup as an unassigned implementer TODO. Resolve preflight
blockers before dispatch. Pass its results in the implementer's existing `[CONSTRAINTS]` slot:
resolved runtime paths, confirmed EdgeKV configuration, required permissions, and readiness or
remaining blockers, without token values. Do not require control-plane credentials merely to
inspect local files; use the EdgeKV management workflow only when needed. Any remote management
operation must follow the EdgeKV [staging-only safety boundary](../akamai-edgekv/SKILL.md).
Do not provision resources or create tokens automatically as a side effect of preflight.

Dispatch exactly one general-purpose subagent with `prompts/implementer-prompt.md`. It writes
source only: no tests, test configuration, or project tooling.

Fill `[NEW_OR_EXISTING]` with the local project state and `[EDGEWORKER_STATE]` with `NEW` or
`EXISTING` for the EdgeWorker itself. Fill `[BUNDLE_VERSION]` with the resolved nonempty version
string unchanged and `[BUNDLE_VERSION_ORIGIN]` with `initial default` or `user-supplied`, based on
the conversation rather than the version value. Fill `[BUNDLE_OPTIONAL_FIELDS]` with the `misc`, `config.logging` and `config.client-ip-header` values the user chose in step 6a, or `none`. Fill `[PROJECT_LAYOUT_REFERENCE]` with the absolute path to
`references/project-layout.md` in this installed skill. For a new local project, fill
`[SOURCE_TEMPLATE_PATHS]` with the absolute paths to `assets/templates/shared/src/bundle.json`
and exactly one entry point: `assets/templates/javascript/src/main.js` or
`assets/templates/typescript/src/main.ts`, according to the confirmed language. Resolve asset
paths from the installed skill directory, not the user's project or this repository's original
location. For an existing local project, use `none` for `[SOURCE_TEMPLATE_PATHS]`; preserve its
source instead of copying a starter over it. Source scaffolding does not create tooling or tests.

When the implementer returns, inspect its EdgeKV integration report and required external
configuration before offering tests. If it identifies new or unresolved EdgeKV requirements,
invoke `akamai-edgekv` to resolve them under the same safety and approval rules. If they cannot
be resolved, report the blocker and do not offer tests or claim implementation is complete.
After resolution, redispatch the implementer with the updated constraints to finish any source
work and rerun its safety checks. For EdgeKV integration, require reported evidence that the
entry point's helper import and the helper's token import resolve to existing runtime files;
a `Status: Complete` label alone is insufficient. Missing files or unchecked imports mean
implementation is incomplete. Keep helper and token contents out of the user-facing report.

When the implementer returns, build an implementation summary for the user. The subagent's report
is not shown to the user, so this summary is the only way they see it. Start with the progress
checklist and each item's final state (for example `Writing bundle.json - done`), marking any item
not `done` as incomplete.

Do not present implementation as complete unless the report has `Status: Complete`. Then include in
the summary the full absolute path of every file created or changed (for example `main.js` and
`bundle.json`) as a list so each can be opened directly, plus the project safety check results as a
separate item (or that a check was not run), the actual bundle version and whether it was defaulted
or user-supplied, required external configuration, and any unresolved items. Manifest parsing and
version agreement must pass before implementation is presented as complete; they do not prove
remote version uniqueness or replace deployment validation.

### Optional Testing

Offer tests only after the implementation review and any required EdgeKV handoff above are
complete, with helper/token import checks passed and no unresolved EdgeKV requirements.

Ask the user once whether they want tests added, and put the full implementation summary above in
the body of that question, followed by the testing question. Do not ask with an empty or generic
body such as "Implementation is complete"; a question that arrives without the summary has been
observed to leave the user without it. Do not assume either answer.

- **Yes:** dispatch exactly one general-purpose subagent with `prompts/tester-prompt.md`, scope
  `TESTS_AND_TOOLING`. Fill `[IMPLEMENTED_FILES]` from the implementation report,
  `[PROJECT_LAYOUT_REFERENCE]` with the absolute path to `references/project-layout.md`, and
  `[TESTING_REFERENCE]` with the absolute path to `references/testing-with-mocks.md`. Fill
  `[NEW_OR_EXISTING]` with the local project state. The tester does not need EdgeWorker state:
  testing operates on local source and tooling and does not perform remote lifecycle operations.
  Both references are supplied on every dispatch. Main-assistant checks may supplement but cannot
  replace the tester's tests and commands.
- **No:** record `tests: not run`. Do not dispatch `TESTS_AND_TOOLING`, author tests, or run
  tests unless the user subsequently requests them. If the user also requests deployment (for
  example, "no, let's just deploy"), continue to Deployment Requirements; otherwise stop.

Before every tester dispatch (including `TOOLING_ONLY`), create exactly these todo items with these
ids, and no per-criterion or other items; omit `write-tests` for `TOOLING_ONLY`:

- `read-references` - Read project and testing references
- `scaffold-tooling` - Set up project tooling
- `write-tests` - Write unit tests
- `run-checks` - Run checks or verify build prerequisites according to scope

Fill `[CHECKLIST_ITEMS]` in the tester prompt with these `id - title` lines. As with the
implementer, the main assistant owns the list and the tester only updates item status. When the
tester returns, print the checklist with each item's final state, marking any item not `done` as
incomplete.

Do not present testing as complete unless the tester report has `Status: Complete` and every
completion condition in the project contract is met. Surface any production fixes the tester made
and any defects it could not resolve to the user.

## Deployment Requirements

### Staging-only safety boundary

EdgeWorker activation, deactivation, rollback, and logging-override operations are limited to
staging, matching the EdgeKV [staging-only safety boundary](../akamai-edgekv/SKILL.md). The MCP
tools reject any other network, so never request, suggest, or dispatch a production operation.
Promotion to production must be done by the user outside this workflow.

Treat Property Manager configuration reported by the implementer as a post-activation follow-up,
not a prerequisite for preparing, creating, uploading, or activating the EdgeWorker. The expected
order is to activate the EdgeWorker on staging, then add or update its Property Manager
behavior and activate the property on staging. Do not require changes to an already configured
property when none are needed. Keep the EdgeKV implementation preflight and helper/token import
checks above unchanged; pending Property Manager work does not waive those requirements.

Fill `[EXTERNAL_CONFIG_STATUS]` with the known configuration status and pending follow-ups, or
`not applicable`. This slot is informational, not a deployment gate. Carry the deployer's pending
external configuration report into subsequent dispatches and user-facing summaries; do not infer
that deployment completed those steps.

If tests were not run:

1. Warn the user that the bundle is untested and obtain acknowledgement once. Reuse an explicit
  confirmation already given in response to that warning; do not ask for a second acknowledgement
  or re-offer tests. Declining tests alone is not acknowledgement of the deployment risk.
2. Inspect the existing build tooling. If it is sufficient, proceed directly to `PREPARE`. If it
  is missing, explain that deployment requires tooling, not unit tests, and dispatch exactly one
  subagent using `prompts/tester-prompt.md` with scope `TOOLING_ONLY` and description
  `Prepare EdgeWorker build tooling`. Set `[TESTING_REFERENCE]` to `not applicable`; do not load
  testing-with-mocks, add `write-tests` to the checklist, or dispatch `TESTS_AND_TOOLING`.
  The deployment request authorizes required local tooling and dependency setup; do not add a
  conversational permission gate for that setup. Honor runtime tool-permission prompts and
  obtain approval before migrating an existing project, as required by the project contract.
3. Pass test evidence of `not tested` and the existing acknowledgement to the deployer. Keep that
  evidence unchanged; build, archive inspection, hashing, and Akamai bundle validation do not count
  as test coverage.

When tests passed, deployment preparation reruns the project's complete non-build checks against
current source before creating the bundle. For an untested deployment, skip tests and all local
quality checks, including formatting, linting, and type checking. PREPARE still builds and inspects
the bundle, calculates its digest, and calls Akamai `validateCodeBundle` before upload.

For a new EdgeWorker, PREPARE does not require an EdgeWorker ID. After successful bundle validation,
collect the new worker's name, group ID, resource tier ID, optional description, and account context,
then obtain explicit user approval for creating that EdgeWorker ID before dispatching `CREATE`. Use
the returned ID for UPLOAD and later operations. Do not ask the user to provide an ID for a worker
that has not been created. For an existing EdgeWorker, retain its confirmed ID, skip CREATE, and use
that ID for UPLOAD and later operations. For UPLOAD, set `[EDGEWORKER_CREATED_THIS_DEPLOYMENT]` to
`yes` only after CREATE succeeds in this deployment, and pass the creation details and the original
pre-CREATE approval in `[CREATE_APPROVAL_EVIDENCE]`. For an existing EdgeWorker, set the flag to `no`
and `[CREATE_APPROVAL_EVIDENCE]` to `not applicable`. Keep this evidence separate from
`[VERBATIM_USER_APPROVAL]`, which must contain approval to create a remote version for UPLOAD.

If a deployer operation is blocked by an authentication or authorization error, relay that the user
can find EdgeGrid credential setup instructions at
<https://techdocs.akamai.com/developer/docs/edgegrid>, then wait for them to fix it.

Before uploading, show the user the EdgeWorker ID, account context, validated bundle path,
validation result, and test evidence. Obtain explicit approval to create a remote version.

After upload, show the user the EdgeWorker ID, uploaded version, target network, validation and test
evidence, and rollback plan. Obtain fresh approval naming that exact EdgeWorker ID, version, and
network (staging) before dispatching activation. The upload approval does not authorize activation.

After successful activation, report the EdgeWorker's active version and network separately from
traffic readiness. Surface any pending external configuration and tell the user to add or update
the EdgeWorkers behavior and activate the property on the same network when that work is pending.
EdgeWorker activation alone does not attach it to a property or prove that it is executing on
traffic. Report any remaining EdgeKV runtime setup as follow-up work without claiming it is ready.
The agent cannot modify Property Manager configuration or activate properties. Explain the required
steps for the user to perform in Property Manager; do not offer to perform them.

UPLOAD calls `listVersions` before `createVersion`. Compare versions using exact string equality,
without numeric ordering or normalization: `"1.0"` and `"1.0.0"` are distinct. If the deployer
returns `Status: Blocked` because the validated bundle version exactly matches an existing
version, no remote change was made. Handle it as a loop that always returns to the deployer:

1. Show the user the conflicting version and returned list of current versions.
2. Dispatch the implementer prompt with a constraint to perform EdgeWorker Version refinement,
   passing that version list and retaining the EdgeWorker ID. If the implementer returns
   `Status: Blocked` requesting a replacement version, ask the user for one and redispatch with
   the selection.
3. When the implementer reports the refinement complete, treat the new version as unconfirmed
   until the user approves it.
4. Redispatch the deployer to redo PREPARE for the new version, then obtain the pre-upload
   approval for it, then redispatch the deployer for UPLOAD.
5. If UPLOAD is blocked again, repeat from step 1.

Once refinement is complete, always continue through steps 3-4. Do not end the turn, report only
that the version changed, or ask whether to retry; the only pauses are the user approvals above.
A version-only refinement does not invalidate existing test evidence, because only
`edgeworker-version` changes; do not redispatch the tester for it.

Before rollback, inspect activation history to identify the current active version and the version
the platform will restore. Obtain fresh approval naming the exact EdgeWorker ID, network, current
version, and intended rollback target version. The rollback subagent must verify that state again
immediately before mutation because `rollbackEdgeworker` selects the previously active version
rather than accepting a version argument. Rollback is staging only; production is unsupported.

## Reference Files

### Use Cases

Load only what's relevant to the user's goal. Do not load all files.

| Goal                        | Use Case                                                                                                                                                   | Load                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| A/B testing / feature flags | Splitting traffic between variants, toggling features, or running experiments at the edge, with or without a third-party platform                          | `references/patterns/ab-testing.md`          |
| Authentication              | Validating JWTs, session cookies, signed URLs, or API keys; acquiring or injecting outbound credentials; or enforcing mTLS at the edge                     | `references/patterns/authentication.md`      |
| Geolocation logic           | Serving content, redirecting, blocking traffic, setting cookies, or returning geo data based on the end user's location                                    | `references/patterns/geolocation.md`         |
| Redirects & URL rewrites    | Issuing 301/302/307 redirects or transparently rewriting request paths and origins at the edge                                                             | `references/patterns/redirects.md`           |
| HTTP Early Hints            | Sending 103 Early Hints to the browser before the full response is ready                                                                                   | `references/patterns/early-hints.md`         |
| Security headers & CSP      | Enforcing security headers and constructing or rewriting Content Security Policy                                                                           | `references/patterns/security-header-csp.md` |
| API gateway                 | Aggregating backends, routing to origins, enforcing auth/RBAC, transforming API payloads, or serving EdgeKV data at the edge                               | `references/patterns/API-gateway.md`         |
| Edge-Side Includes          | Assembling or enriching HTML responses by resolving include markers, injecting shared template zones or ESI markup, or fetching ESI fragments at the edge  | `references/patterns/esi.md`                 |
| Waiting rooms               | Gatekeeping traffic to a virtual waiting room during high-demand events by validating a signed queue token and redirecting unvalidated visitors to a queue | `references/patterns/waiting-rooms.md`       |
