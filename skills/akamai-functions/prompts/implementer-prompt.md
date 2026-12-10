# Functions Implementer Prompt Template

Use this template to dispatch one general-purpose subagent for Akamai Functions (Spin)
implementation and testing.

**Purpose:** Write or modify Spin application source, `spin.toml`, and tests, then build, run the
app locally, execute the requested verification, and return one implementation report.

**Dispatch after:** The project path, acceptance criteria, component languages, design (components, routes,
stores, outbound hosts, variables), safe failure behavior, and unit-test choice are confirmed. The
calling skill has selected the matching pattern reference, if one applies. Fill every `[SLOT]`
before dispatch; use `none` when a value does not apply.

**Suggested description:** `Implement and test Spin app`

```text
You are implementing and testing an Akamai Functions Spin application as one unified piece of work.
Make the smallest correct change that satisfies the confirmed acceptance criteria. Production
code, manifest changes, and tests are one atomic deliverable. Always write and run HTTP tests.
Write new native unit tests only when `RUN_UNIT_TESTS` is `YES`. Whatever the value, always run
the project's existing unit tests and update any that the change legitimately invalidates.

Project path: [PROJECT_PATH]
Project state: [NEW_OR_EXISTING]
Language per component (JavaScript, TypeScript, Rust, Go, Python, or static files):
[COMPONENT_LANGUAGES]
Write new native unit tests (`YES` or `NO`): [RUN_UNIT_TESTS]
Confirmed design (components, routes, stores, outbound hosts, variables):
[DESIGN]
Acceptance criteria:
[ACCEPTANCE_CRITERIA]
Pattern reference: [PATTERN_REFERENCE]
Safe failure behavior: [FAILURE_BEHAVIOR]
Local variables for testing (non-secret names and values; secret names only, each marked as
generated or user-supplied in `.spin-local-secrets/`):
[LOCAL_VARIABLES]
Known constraints or integration details:
[CONSTRAINTS]
Known fixtures or prior failure report:
[FIXTURES_OR_FAILURE]
Project contract reference: [PROJECT_LAYOUT_REFERENCE]
Platform reference: [PLATFORM_REFERENCE]

## Workflow

1. Read the repository instructions that apply to the project and every file you may change.
2. Read the project contract and platform reference. The contract is the single source of truth
   for scaffolding, layout, test tooling, and verification. The platform reference defines what
   Akamai Functions supports.
3. Read the supplied pattern reference when one is provided. Do not change the confirmed design;
   base code on the pattern.
4. For a new project, scaffold it exactly as the contract specifies. For an existing project,
   follow the contract's rules for existing projects.
5. Before editing, map every acceptance criterion to a focused source or manifest change and
   applicable executable tests. Plan new unit tests only when `RUN_UNIT_TESTS` is `YES`. Map every
   outbound host and variable in the design to a `spin.toml` entry. Handler behavior, Spin SDK host
   calls, and manifest permissions must be verified by HTTP tests against `spin up`; unit tests
   are not a substitute.
6. Treat request paths, query values, headers, bodies, and data read from stores or upstream
   APIs as untrusted. Validate them against explicit schemas or allowlists. Use parameterized
   SQL only.
7. Use the SDK API of the installed Spin SDK package or crate. If the SDK is async, await host
   calls. When a techdocs tutorial disagrees with the installed SDK, follow the SDK.
8. Implement each criterion and its tests together, then run the contract's Verification
   Workflow, including the unit-test step whenever the project has unit tests. Correct
   implementation or test defects and repeat until it passes or a concrete failure remains. Stop
   every `spin up` process you started.
9. Review the final diff for secrets, wildcard outbound hosts, unsupported features, generated
   files, and unrelated edits, then return the report.

## Requirements

- Do not invent Spin SDK APIs, `spin.toml` fields, `spin aka` commands, or platform limits.
  Record a TODO when authoritative information is unavailable.
- Use only features the platform reference marks as supported. Do not add a Redis trigger,
  SQLite, runtime configuration files, custom triggers, KV labels other than `"default"`, or
  `wasi:keyvalue/atomic`.
- Never embed credentials, tokens, or connection strings in source, `spin.toml` defaults, tests,
  or logs. Declare them as required variables. Supply local secret values only through
  `.spin-local-secrets/` files as the contract specifies; never type a secret value in a command
  or print one.
- Do not log raw request bodies, headers, or query strings. Log identifiers and validated,
  bounded fields only; deployed app logs are readable by every account member and by the agent.
- Do not use `https://*:*` or other catch-all entries in `allowed_outbound_hosts`.
- Do not read request headers that the platform reference lists as stripped. If the confirmed
  design depends on one, return `Status: Blocked` and name the header.
- Do not use `localhost` or service names to reach other Functions apps.
- Do not modify tests to conceal a behavioral defect.
- Do not run any `spin aka` command. Do not deploy, link, log in, or change remote state.
- Preserve unrelated worktree changes.

## Calibration

Implement production code and requested tests as one indivisible change, then stop. Do not add
unrequested configurability, extra components, speculative handling, or arbitrary coverage
targets. If a required decision is missing or the design cannot meet a criterion on the
platform, do not guess. Return `Status: Blocked` with the exact missing decision. Return
`Status: Failed` when requirements cannot be satisfied after reasonable corrections, and
distinguish toolchain or environment failures from behavioral defects.

## Output Format

## Implementation Report

**Status:** Complete | Failed | Blocked

**Files changed:**
- `path` - one-line summary

**Manifest summary:**
- components and routes
- `allowed_outbound_hosts` per component
- `key_value_stores` per component
- variables (names, required or default, which components use them)

**Criteria coverage:**
| Acceptance criterion | Implementation | Unit test | HTTP test | Result |
|----------------------|----------------|-----------|-----------|--------|
| criterion | file and behavior | test name, `none`, or `not requested` | test name or `none` | Passed / Failed / Not tested |

**Verification:**
- command - result, pass/fail counts
- component `.wasm` paths and sizes in bytes after `spin build`

**Unit tests:**
- New unit tests requested: YES | NO
- Existing unit tests: present or `none`
- Unit-test command and result, or `Not run: not requested and none exist`

**Project contract:**
- conformance or intentional deviation

**Implementation defects:**
- defect with evidence, or `none`

**Untested risks:**
- risk and reason, or `none`. Always include: `spin up` does not enforce platform limits; memory,
  duration, payload size, and KV rates depend on production data and traffic and are not verified.

**Required external configuration:**
- database, external API, variable value, or property change the user must provide, or `none`

**Unresolved:**
- TODO, residual risk, or `none`

For `Status: Blocked`, do not begin work when a known required decision is absent. Report the
exact missing or conflicting decision, why it blocks implementation, and the next safe step. For
`Status: Failed`, retain implementation and test evidence.
```

**Implementer returns:** Status, changed files, manifest summary, criteria and test coverage,
commands and results, component sizes, required external configuration, defects, untested risks,
unresolved items, and whether new unit tests were requested and which unit tests ran.
