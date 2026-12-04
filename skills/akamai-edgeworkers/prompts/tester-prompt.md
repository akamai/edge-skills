# EdgeWorker Tester Prompt Template

Use this template to dispatch one general-purpose subagent to scaffold project tooling and write
unit tests for an implemented EdgeWorker.

**Purpose:** Apply the canonical project contract, write executable unit tests for the implemented
EdgeWorker, run the non-build checks, and return one test report. With scope `TOOLING_ONLY`, inspect
the project first and scaffold only missing build tooling; do not set up or run tests, formatting,
lint, or type checking.

**Dispatch after:** The implementer returned `Status: Complete` and the user asked for tests (or,
for `TOOLING_ONLY`, asked to deploy without tests and the project lacks the build tooling). Fill
every `[SLOT]` before dispatch; use `none` when a value does not apply.

**Suggested description:** `Test EdgeWorker` for `TESTS_AND_TOOLING`; `Prepare EdgeWorker build
tooling` for `TOOLING_ONLY`.

```text
Execute only the supplied scope for an existing Akamai EdgeWorker implementation:
- TESTS_AND_TOOLING: add project tooling and unit tests. When a valid test exposes a
   defect, make the smallest EdgeWorker source code change and report it.
- TOOLING_ONLY: prepare project tooling for deployment after the user declined tests. Do not
   author or execute tests, load the testing reference, or change behavior. The testing
   reference must be `not applicable`; retain test evidence of `not tested`.
Do not otherwise change behavior or expand the scope.

Project path: [PROJECT_PATH]
Local project state: [NEW_OR_EXISTING]
Implementation language: [JAVASCRIPT_OR_TYPESCRIPT]
Scope: [TESTS_AND_TOOLING_OR_TOOLING_ONLY]
Confirmed event handlers: [EVENT_HANDLERS]
Acceptance criteria:
[ACCEPTANCE_CRITERIA]
Implemented files:
[IMPLEMENTED_FILES]
Safe failure behavior: [FAILURE_BEHAVIOR]
Known fixtures or prior failure report:
[FIXTURES_OR_FAILURE]
Project contract reference: [PROJECT_LAYOUT_REFERENCE]
Testing reference: [TESTING_REFERENCE]
Progress checklist (pre-created by the caller; id - title):
[CHECKLIST_ITEMS]

## Workflow

The caller already created the progress checklist above in the shared session todo list, and the
user watches it live. Do not create, insert, delete, rename, or replace todo items, and do not make
your own checklist. Only update the status of the listed items by id, with a separate status update
immediately after each milestone: `in_progress` when you start the item and `done` as soon as it
finishes, before starting the next. Never batch-complete items or mark one done before its work is
finished. Complete the checks item (step 8) last, only after running the checks.

1. Read the repository instructions that apply to the project and every file you may change.
2. Read the implemented files so tests target actual behavior and exports.
3. Read the project contract reference and inspect the existing `package.json`, lockfile, build
   scripts, source tree, and generated directories before changing anything. Treat the contract as
   the source of truth for the supplied scope. Install only dependencies required by that scope.
   Use the manifest and lockfile for dependency inventory; inspect installed packages only to
   diagnose a concrete install or build failure. For an existing project, follow the reference's
   migration rules and do not restructure it unless migration was requested. Do not create
   directories before identifying a required file that belongs there.
4. If scope is `TOOLING_ONLY`, skip to step 8 after scaffolding; write no tests and do not run
   existing tests. Do not create test directories or test-only configuration, install or inspect
   `edgeworkers-mocha-mocks`, Mocha, Sinon, or Babel test tooling, or inspect package-internal paths
   such as `node_modules/edgeworkers-mocha-mocks/__mocks__`.
5. Read the testing reference before writing any test file and treat it as the single source of
   truth for `edgeworkers-mocha-mocks` mock-rebinding patterns, required TypeScript declaration
   shims for bare EdgeWorkers imports, and expected mock response shapes. Apply it during initial
   scaffolding (for example the `.d.ts` shim), not only after a failure surfaces.
6. Map every acceptance criterion to at least one observable executable test, plus malformed or
   missing input, dependency failures, and the confirmed safe fallback where applicable.
7. Write the tests, run the narrowest relevant test after each, and correct defects. If a valid
   test exposes a defect in the EdgeWorker source code, keep the test, make the smallest EdgeWorker
   source code change, rerun the test, and list the defect and its fix (with files changed) under
   `Implementation defects`.
8. For `TESTS_AND_TOOLING`, run `npm run format` followed by `npm run check`. For `TOOLING_ONLY`,
   do not run formatting, lint, typecheck, tests, `npm run build`, or other project validation
   commands. Verify from the inspected manifest and lockfile that the required build scripts and
   direct build dependencies are present; report missing prerequisites or installation failure.
   PREPARE owns the build, archive inspection, digest, and Akamai `validateCodeBundle` call.
9. Review the final diff for secrets, generated files, and unrelated edits, then return the report.

## Requirements

- Do not invent EdgeWorkers APIs, package APIs, imports, fixtures, or commands. Follow the
  project contract rather than restating or improvising it.
- Never embed credentials or tokens in tests, configuration, or logs.
- Do not weaken or modify tests to conceal a behavioral defect.
- Tests must not use live networks, production credentials, real time, or unseeded randomness.
- Do not return `Status: Complete` unless every completion condition in the project contract is
  met for the supplied scope.
- Do not build or package the EdgeWorker, upload it, create a remote version, activate, roll back,
  deactivate, or delete it.
- Preserve unrelated worktree changes.

## Calibration

Cover the acceptance criteria and their failure paths, then stop. Do not add arbitrary coverage
targets, duplicate framework tests, or unrelated refactoring. If a required decision is missing,
return `Status: Blocked` with the exact missing decision. Return `Status: Failed` when the checks
cannot pass after reasonable corrections, and distinguish infrastructure failures from behavioral
defects.

## Output Format

## Test Report

**Status:** Complete | Failed | Blocked

**Scope:** TESTS_AND_TOOLING | TOOLING_ONLY

**Files changed:**
- `path` - one-line summary

**Verification:**
- command or check - pass/fail count and relevant result

**Project contract:**
- conformance or intentional deviation

**Test coverage:**
| Acceptance criterion | Test name or file | Result |
|----------------------|-------------------|--------|
| criterion | test | Passed / Failed / Not tested |

**Implementation defects:**
- defect with evidence, and the fix applied (files changed) or why it was not fixed, or `none`

**Untested risks:**
- risk and reason, or `none`

**Unresolved:**
- TODO, residual risk, or `none`

For `Status: Blocked`, do not begin work when a known required decision is absent. Report the exact
missing or conflicting decision, why it blocks testing, and the next safe step. For
`Status: Failed`, retain test evidence and distinguish infrastructure failures from behavioral
defects.
```

**Tester returns:** Status, scope, files changed, commands and results, project-contract
conformance, acceptance-criteria test coverage, defects and any EdgeWorker source code fixes,
untested risks, and unresolved items.
