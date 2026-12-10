# Canonical Functions Project Layout

<!-- Docs:
https://techdocs.akamai.com/akamai-functions/docs/quickstart
https://spinframework.dev/v4/writing-apps
https://spinframework.dev/v4/running-apps
-->

## Applies When

Use this guide whenever the skill creates a new Spin application for Akamai Functions, or when
the user explicitly asks to standardize an existing project. The implementer and deployer
prompts treat it as the project contract.

## Overview

Every new project starts from an Akamai Functions template and keeps the template's build
command. Verification has two layers:

- **Unit tests** run with the language's native test runner on the host. New unit tests are
  written only when the user requests them; unit tests the project already has always run. They
  can only test target-agnostic code: modules that do not import the Spin SDK.
- **HTTP tests** run against the built component in `spin up`. They are the only layer that
  exercises the host-guest boundary: the handler entry point, request and response conversion,
  Spin SDK host calls (KV, variables, outbound HTTP, databases), and `spin.toml` permissions;
  they are required for implementation verification.

Handlers stay thin so that as much logic as possible is target-agnostic.

## Prerequisites

The toolchain in `setup.md` is installed for every component language. Each component's language
is confirmed.

## Key Commands / Workflow

### Scaffold

Use the single-component scaffold when the confirmed design has one component. Use the
multi-component scaffold when it has two or more components built from source, or components in
different languages.

#### Single Component

```shell
spin new -E akamai-functions -t <template> --accept-defaults <app-name>
cd <app-name>
```

| Language | Template | Then run |
|----------|----------|----------|
| JavaScript | `http-js` | `npm install` |
| TypeScript | `http-ts` | `npm install` |
| Rust | `http-rust` | nothing |
| Go | `http-go` | `go mod tidy` |
| Python | `http-py` | `python3 -m venv .venv`, activate it, `pip install -r requirements.txt` |

Install SDK packages only when the design needs them, for example `@spinframework/spin-kv`,
`@spinframework/spin-variables`, `@spinframework/spin-postgres`, or `@spinframework/spin-mysql`
for JavaScript and TypeScript. The Rust, Go, and Python SDKs expose these as modules.

#### Multi-Component, Mixed Languages

```shell
spin new -t http-empty --accept-defaults <app-name>
cd <app-name>
spin add -t <template> --accept-defaults -v http-path=<route> <component-id>
```

- Run `spin add` once per component, using the template from the table above for that
  component's language and the route from the confirmed design. Each component gets its own
  subdirectory named after its ID, and `spin add` sets `workdir` in its build table.
- Run the table's "Then run" step inside each component's directory.
- For a static frontend, use `spin add -t static-fileserver --accept-defaults -v http-path=/...
  -v files-path=<frontend-dir>/dist <component-id>`, scaffold the frontend project in
  `<frontend-dir>/` with its own tooling, and add the build table from
  `patterns/frontend-and-api.md`.
- `spin add` has no `-E` option and uses locally installed templates. `http-empty` and
  `static-fileserver` come from the `https://github.com/spinframework/spin` template repository;
  see `setup.md`. After scaffolding, check each component against the SDK notes in `setup.md`
  Troubleshooting.

### Verification Workflow

Run in this order. Every step that applies must pass. In a multi-component app, run steps 1 and 2
inside each component's directory; run the remaining steps once from the directory with
`spin.toml`.

1. For TypeScript, run `npm run typecheck`.
2. Unit tests (see the table below), when the user requested them or the project already has
   unit tests. Only the implementer runs this step; PREPARE and ROLLBACK skip it.
3. Run `spin build`.
4. Start the app in the background on a free local port, supplying every required variable as
   described in [Local Test Variables](#local-test-variables):
   `spin up --listen 127.0.0.1:<port> --variable <name>=<value>
   --variable <secret>=@.spin-local-secrets/<secret>`. Wait until the port answers.
5. Run the HTTP tests with `SPIN_BASE_URL=http://127.0.0.1:<port>` and
   `SPIN_LOCAL_SECRETS_DIR=<absolute path to .spin-local-secrets>`.
6. Stop `spin up`. On failure, read `.spin/logs/` for component stdout and stderr.
7. Record each component `.wasm` path and size, and the total size of any `files` directories.

## Configuration

### Layout

| | JavaScript / TypeScript | Rust | Go | Python |
|---|---|---|---|---|
| Handler | `src/index.js` / `src/index.ts` | `src/lib.rs` | `main.go` | `app.py` |
| Target-agnostic logic | `src/lib/`, no `@spinframework/*` imports | modules with no `spin_sdk` imports | `internal/<name>/`, no Spin SDK imports | `logic/` package, no `spin_sdk` imports |
| Unit tests | `test/unit/*.test.{js,ts}` with Vitest | `#[cfg(test)]` modules, `cargo test --lib` on the host target | `go test ./internal/...` | `tests/unit/test_*.py` with pytest |
| HTTP tests | `test/http/*.test.{js,ts}` with Vitest | separate `http-tests/` crate using `ureq` | `test/http/*_test.go` with build tag `http`, `go test -tags http ./test/http/...` | `tests/http/test_*.py` with pytest and `urllib.request` |

- JavaScript and TypeScript `package.json` keeps the template `build` script and adds
  `"test:http": "vitest run test/http"`. Add `"test": "vitest run test/unit"` and `test/unit/`
  only when the project has unit tests; Vitest fails when it finds no test files. TypeScript also
  adds `"typecheck": "tsc --noEmit"`, which always runs. Vitest is a dev dependency.
- Python keeps test tools in `requirements-dev.txt`, never in `requirements.txt`.
- Unit tests never import the handler module or the Spin SDK. SDK bindings only work inside the
  Wasm component under a Spin host.
- Rust: `cargo test` builds for the host, so it tests only target-agnostic modules. If the crate
  cannot build for the host because of the SDK or a default Wasm target, move the
  target-agnostic logic into a workspace member crate without `spin-sdk` and test that crate.
- The Rust `http-tests/` crate is not a dependency of the app and is not built by `spin build`.
- Rust builds that use `patterns/build-time-data.md` declare the `wasi` crate as a
  `cfg(target_arch = "wasm32")` dependency so `cargo test --lib` builds on the host.
- Keep the template `.gitignore`. Add `.spin-local-secrets/` for every project, `.venv/` for
  Python, and `http-tests/target/` for Rust. Keep lockfiles committed.

### Local Test Variables

Secret values never appear on a command line, in source, or in test files. Keep them in
`.spin-local-secrets/`, beside `spin.toml`, one file per variable named after it.

- **Non-secret variables**, such as a feature switch or a public base URL: pass inline with
  `--variable <name>=<value>`.
- **Secrets the app only compares or forwards to a test double**, such as an admin token:
  generate a random value into the file without printing it, for example
  `mkdir -p .spin-local-secrets && openssl rand -hex 16 | tr -d '\n' >
  .spin-local-secrets/admin_token`.
- **Secrets that must be real**, such as a connection string for a user-supplied test database:
  ask the user to create `.spin-local-secrets/<name>` themselves.
- Pass each secret with `--variable <name>=@.spin-local-secrets/<name>`. HTTP tests that need a
  secret, for example to send the admin token, read `$SPIN_LOCAL_SECRETS_DIR/<name>` at run time.
- Never print, `cat`, or echo files in `.spin-local-secrets/`. Add `.spin-local-secrets/` to
  `.gitignore` before writing the first file.

### Multi-Component Layout

- Each component directory follows the layout above for its own language, including its unit
  tests. Paths in the table are relative to that directory.
- One HTTP test suite covers the whole app and lives at the app root, beside `spin.toml`. Use
  Vitest in `test/http/` with a root `package.json` when the app already needs Node.js (any
  JavaScript or TypeScript component, or a frontend built with npm). Otherwise use the HTTP test
  layout of the API component's language at the app root.

### Manifest Ownership

The implementer owns `spin.toml`: component IDs, `[[trigger.http]]` routes,
`allowed_outbound_hosts`, `key_value_stores = ["default"]`, the application `[variables]` table,
and each `[component.<id>.variables]` table. Do not edit the template's `source` or
`[component.<id>.build]` values unless a rename requires it, or the confirmed design uses
`patterns/build-time-data.md`. That pattern adds data steps to the build command; its Rust variant
also replaces the template with the pattern's `wasm32-wasip1` build. The user may also edit `spin.toml`
by hand: read the current file before every change and preserve entries the user added.

## Testing Contract

Production code and its tests are one atomic implementation deliverable. The implementer writes new
unit tests only when the user requested them, always runs the project's existing unit tests and
updates any the change legitimately invalidates, and always writes and runs HTTP tests for each
acceptance criterion observable over HTTP. Correct defects before moving on.

| Layer | Proves | Cannot prove |
|-------|--------|--------------|
| Unit tests | Validation, parsing, routing decisions, transformations, error mapping | Anything that crosses into the Spin host |
| HTTP tests against `spin up` | Handler wiring, SDK host calls, manifest permissions, variable resolution, real request and response encoding | Platform limits, platform KV and region behavior |

- Unit tests may use in-memory fakes for KV, variables, databases, and outbound HTTP when logic
  takes them through small interfaces. Fakes show how the logic uses the interface, not how the
  real host API behaves, so they never replace an HTTP test. Unit tests never call the network.
- Every acceptance criterion observable over HTTP needs a passing HTTP test. A criterion covered
  only by unit tests is not covered.
- HTTP tests exercise every code path that calls a host API, so missing `allowed_outbound_hosts`,
  `key_value_stores`, or variable entries fail locally. They cover status codes, headers, bodies,
  malformed input, and missing variables or data. Tests create the KV data they read and use
  unique key prefixes. Do not delete the user's `.spin/` directory.
- HTTP tests must not call production databases or APIs. When a criterion depends on an external
  service the user has not supplied a test instance for, report the host call and the criterion as
  untested risks. When the project has unit tests, unit tests with fakes cover the surrounding
  logic; otherwise report that logic as an untested risk too.
- Do not use `spin-test`. It has only canary releases, and its documentation targets Spin 2 and
  `wasm32-wasip1`, not Spin 4.
- Tests use fixed clocks and seeded randomness.
- Do not weaken a valid test to make it pass.

Implementation is complete when every applicable step of the Verification Workflow passes,
including every unit test that ran. When new unit tests were not requested and the project has
none, report unit tests as not requested and not run. Every acceptance criterion observable over
HTTP still requires passing HTTP coverage. Deployment preparation and rollback run the
Verification Workflow without the unit-test step and do not require the user's unit-test choice.

## Troubleshooting

- `Destination not allowed` or `HttpError::DestinationNotAllowed`: add the exact scheme, host, and
  port to the component's `allowed_outbound_hosts`.
- `no provider resolved required variable`: supply the variable with `--variable`, using
  `<name>=@.spin-local-secrets/<name>` for secrets.
- `no variable for "<component>"."<name>"`: add the variable to `[component.<id>.variables]`.
- Port 3000 in use: pass `--listen 127.0.0.1:<other-port>`.
- JavaScript SDK calls fail outside the `fetch` handler: move them inside the handler.
- For an existing project that differs from this guide, preserve its structure unless migration
  was requested. Add tests with its existing tools and report the difference.

## See Also

- https://techdocs.akamai.com/akamai-functions/docs/quickstart
- https://spinframework.dev/v4/writing-apps
- https://spinframework.dev/v4/running-apps
- https://spinframework.dev/v4/variables
