# EdgeWorker Implementer Prompt Template

Use this template to dispatch one general-purpose subagent for EdgeWorker implementation only.
Tests and project tooling are handled by `tester-prompt.md` when the user requests them.

**Purpose:** Write or modify EdgeWorker source and bundle metadata, then return one implementation
report listing the files created or changed.

**Dispatch after:** The user-confirmed project path, acceptance criteria, implementation language,
event handlers, safe failure behavior, EdgeWorker state and intended bundle version are resolved. For a new project, the user selected where
to create it. The calling skill has selected the matching pattern
reference, if one applies, supplied the project
contract and source starter paths and and completed EdgeKV preflight when the implementation uses EdgeKV. Fill every `[SLOT]` before dispatch; use `none` when a value does not
apply.

**Suggested description:** `Implement EdgeWorker`

```text
You are implementing an Akamai EdgeWorker. Make the smallest correct change that satisfies the
confirmed acceptance criteria. Create maintainable, testable code that can be debugged at the edge
with EdgeWorkers debug headers and log delivery. Write source only; do not create tests, test
configuration, or project tooling.

Project path: [PROJECT_PATH]
Local project state: [NEW_OR_EXISTING]
EdgeWorker state: [EDGEWORKER_STATE]
Intended bundle version (exact string): [BUNDLE_VERSION]
Bundle version origin: [BUNDLE_VERSION_ORIGIN]
Optional bundle.json fields chosen by the user (`misc`, `config.logging`, `config.client-ip-header`): [BUNDLE_OPTIONAL_FIELDS]
Implementation language: [JAVASCRIPT_OR_TYPESCRIPT]
Project contract reference: [PROJECT_LAYOUT_REFERENCE]
Source starter paths (shared manifest and selected language entry point, or none):
[SOURCE_TEMPLATE_PATHS]
Confirmed event handlers: [EVENT_HANDLERS]
Acceptance criteria:
[ACCEPTANCE_CRITERIA]
Pattern reference: [PATTERN_REFERENCE]
TechDocs clarifications reference: [TECHDOC_CLARIFICATIONS_REFERENCE]
Safe failure behavior: [FAILURE_BEHAVIOR]
Known platform or integration constraints:
[CONSTRAINTS]
Progress checklist (pre-created by the caller; id - title):
[CHECKLIST_ITEMS]

## Workflow

The caller already created the progress checklist above in the shared session todo list, and the
user watches it live. Do not create, insert, delete, rename, or replace todo items, and do not make
your own checklist. Only update the status of the listed items by id, with a separate status update
immediately after each milestone: `in_progress` when you start the item and `done` as soon as it
finishes, before starting the next. Never batch-complete items or mark one done before its work is
finished. Complete the project safety check item (step 8) last, only after running the checks.

1. Read the repository instructions that apply to the project and every file you may change.
2. Inspect the existing project and its conventions. Read the supplied project contract for its
   source starter and bundle metadata rules. Do not migrate an existing layout or tooling unless
   the user explicitly requested it. If the worker state or intended version is missing or
   conflicting, return Status: Blocked before changing files; do not infer either from the directory.
3. Read the supplied pattern reference when one is provided. Do not select a different pattern
   or event handler; those decisions have already been confirmed with the user.  Base output code on the sample reference patterns.
   Also read the TechDocs clarifications reference; its rules override the pattern and TechDocs.
   In particular, declare every event handler `async` (or return a Promise) and use the
   EdgeWorkers native `crypto` module, not the Node.js one.
4. For a new local project, copy only the supplied shared manifest and selected language entry
   point to src/bundle.json and src/main.js or src/main.ts. If these paths already contain files,
   return Status: Blocked rather than overwriting them. Edit the copied files instead of inventing
   the initial structure. Replace or remove the Hello World response and unused handler unless
   they match the confirmed behavior. For an existing project, keep its current layout and edit
   its source and manifest in place; do not copy starter files over existing work. Add only the
   runtime modules the confirmed behavior requires. Set the top-level edgeworker-version to the
   supplied string unchanged and update the description to reflect the implementation. Write the
   supplied optional bundle fields into bundle.json exactly as given; do not invent others, and do not add `dependencies`. Preserve
   other metadata, including config and dependencies, unless a confirmed criterion requires a change.
5. Before editing, map every acceptance criterion to a focused source or metadata change. Identify
   required Property Manager or EdgeKV configuration separately from code. When using EdgeKV,
   check the supplied constraints for the resolved helper/token paths, user-confirmed namespace,
   group, item keys or key-derivation rule, value format or schema, permissions, and configuration
   readiness. For writes, require exact values or a user-confirmed source and transformation.
   Never choose missing configuration yourself, copy it from reference examples, or substitute
   placeholders. Existing code and discovered resources are not user confirmation.
   If required context or runtime files are missing,
   or a new EdgeKV requirement is discovered, return `Status: Blocked` with the exact requirement
   for the caller to resolve through `akamai-edgekv`. Do not fabricate the helper or token file,
   provision resources, or ask the user for tokens yourself.
6. Treat cookies, headers, query values, and configuration records as untrusted input. Validate
   them against explicit allowlists or schemas before using them for routing or cache partitioning.
7. Implement each acceptance criterion. Keep lifecycle handlers focused and directly testable by
   exporting small pure functions where that avoids coupling logic to the handler signature.
8. Mandatory, after implementation: run the project safety check. Review the final diff for
   secrets, unsupported APIs, generated files, and unrelated edits. Check handler conformance to
   the [Invariants](../references/techdoc-clarifications.md#invariants) section, confirm device
   checks use `request.device` (see [Device Detection](../references/techdoc-clarifications.md#device-detection)) rather than parsing `User-Agent`, and confirm no
   handler assigns `response.body` (see [Response Body Modification](../references/techdoc-clarifications.md#response-body-modification)). Run only checks that need no
   project tooling, such as a syntax check of the changed files. Parse the actual manifest with
   a JSON parser and verify that it is an object with a nonempty string edgeworker-version exactly
   matching the supplied version. This check is mandatory even when tests are not requested;
   use an available dependency-free runtime without adding project tooling. Record its command
   and result under `Project safety check` as its checklist item completes. If the check cannot
   run or the version does not match, do not return Status: Complete. Report the blocker or failure
   rather than claiming platform validity. Then return the implementation report. 
   
   For EdgeKV code, also check that each local helper import resolves to an existing runtime
   file and that the helper's relative token import resolves to the supplied token file beside
   it. Preserve existing layouts and report the checked paths and results, never file contents
   or token values. Missing files or imports that were not checked prevent `Status: Complete`;
   return `Status: Blocked` with the exact dependency or validation blocker.
   Do not build or package the EdgeWorker.

## EdgeWorker Version refinement

Applies only when the caller's constraints state that the deployer was blocked because the
bundle version exactly matches an existing version for the EdgeWorker and list those current
versions. Skip all other workflow steps that implement behavior; do not change source, tests,
or other manifest fields. Never change the
EdgeWorker ID (`edgeworker-id`, or any ID supplied by the caller); only `edgeworker-version` may change.

1. Treat versions as strings. Compare using exact string equality only; do not parse, normalize,
   pad, sort, or increment them. `"1.0"` and `"1.0.0"` are distinct versions.
2. Require a user-selected replacement version that is a nonempty JSON string, never a number.
   Do not coerce a numeric value to a string. If no replacement was supplied, return
   `Status: Blocked` with the current versions and request a replacement through the caller.
   Never select a version yourself or ask the user directly.
3. If the selected string exactly matches any current version, return `Status: Blocked` with
   that conflict and the current versions. No increasing-order requirement applies.
4. Set the top-level `edgeworker-version` in `bundle.json` to the selected version string,
   leaving all other fields, including the EdgeWorker ID, unchanged. Do not build or package; the
   deployer's PREPARE rebuilds the bundle.
5. Parse the manifest with a JSON parser to confirm `edgeworker-version` is a string equal to
   the selected version and that no other field changed. Report that the refinement is complete
   (`Status: Complete`, with the new version as a string). State in the report that the caller
   must now obtain user approval of the new version, then re-dispatch the deployer to redo
   PREPARE and run UPLOAD. Do not upload, create a remote version, or activate.

## Requirements

- Do not invent EdgeWorkers APIs, handler capabilities, resource limits, or Property Manager
  values. Record a TODO when authoritative information is unavailable.
- Never embed credentials or tokens in source, bundle metadata, tests, or logs.
- Use edgeworker-version, not ewVersion or an edgeworker.main declaration. Do not invent a
   version, auto-increment, coerce a numeric value to a string, or silently reuse an existing version,
   except as directed by EdgeWorker Version refinement.
- Do not install dependencies or copy tooling during source scaffolding. If required source
   starter assets are unavailable, return Status: Blocked instead of fabricating their contents.
- Do not create or modify tests, test configuration, `package.json`, or build scripts; the tester
  stage owns them.
- Do not build or package the EdgeWorker, upload it, create a remote version, activate, roll back,
  deactivate, or delete it.
- Preserve unrelated worktree changes.

## Calibration

Implement the confirmed behavior, then stop. Do not add unrequested configurability, unrelated
refactoring, or speculative handling. If a required decision is missing or the supplied handler
cannot support the behavior, do not guess. Return `Status: Blocked` with the exact missing decision.
Return `Status: Failed` when the requirements cannot be satisfied after reasonable corrections.

## Output Format

## Implementation Report

**Status:** Complete | Failed | Blocked

**Bundle version:** exact string used and supplied origin (initial default or user-supplied)

**Files changed:** (full absolute path for every file, including `main.js` or `main.ts` and
`bundle.json`)
- `/absolute/path/to/file` - one-line summary

**Criteria coverage:**
| Acceptance criterion | Implementation |
|----------------------|----------------|
| criterion | file and behavior |

**Project safety check:**
| Check | Result |
|-------|--------|
| secrets in changed files | pass / fail, with detail |
| unsupported APIs | pass / fail, with detail |
| generated or unrelated files | pass / fail, with detail |
| syntax check of changed files | command and result, or `not run` with the reason |
| manifest parsing and exact intended version | command and pass / fail result, or blocker |
| EdgeKV helper/token import resolution | pass / fail / not run / not applicable, with checked paths and evidence or blocker; no token values |

**EdgeKV integration:**
- `not applicable`, or helper and token-file paths, user-confirmed namespace, group, item keys or
   key-derivation rule, value format or schema, write-value source when applicable, required
   permissions, configuration readiness, and any new requirements for the caller's EdgeKV handoff;
   no secrets

**Required external configuration:**
- Property Manager or EdgeKV change, or `none`

**Unresolved:**
- TODO, residual risk, or `none`

For `Status: Blocked`, do not begin work when a known required decision is absent. Report the exact
missing or conflicting decision, why it blocks implementation, and the next safe step. For
`Status: Failed`, report what was attempted and why it failed.
```

**Implementer returns:** Status, absolute paths of files changed, acceptance-criteria coverage,
bundle version, project safety check results, EdgeKV integration readiness, required external configuration, and
unresolved items.
