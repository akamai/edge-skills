# Canonical EdgeWorker Project Layout

<!-- Docs:
https://github.com/akamai/edgeworkers-unittest/tree/main/mocha
https://techdocs.akamai.com/edgeworkers/docs/code-bundle-format
-->

## Applies When

Use this guide whenever the skill creates a new JavaScript or TypeScript EdgeWorker project, or
when the user explicitly asks to migrate an existing project to the standard layout. Also use its
bundle metadata rules whenever editing an existing EdgeWorker; these rules do not authorize a
layout or tooling migration.

## Overview

Every new EdgeWorker project has the same source, test, quality, and build interface. Deployable
code lives under `src/`; tests and development tools remain outside it. The project provides
`npm run build` for deployment preparation, but scaffolding and unit testing do not create a
bundle. The implementer copies and edits the source starter only. The tester stage scaffolds the
remaining tooling contract when tests or deployment tooling are requested.

## Bundle Metadata

Follow the [official bundle format](https://techdocs.akamai.com/edgeworkers/docs/code-bundle-format).
The required manifest field is a top-level string named `edgeworker-version`:

```json
{
  "edgeworker-version": "1.0",
  "description": "Hello World Example",
  "config": {
    "logging": {
      "level": "error"
    },
    "subrequest": {
      "invoke-for-edgeworker-clients": false
    },
    "client-ip-header": false
  }
}
```

When creating a new `bundle.json`, always include the `config.logging.level`,
`config.subrequest.invoke-for-edgeworker-clients` and `config.client-ip-header` fields. The values
shown are defaults and may be changed to fit the task; `edgeworker-version` and `description` also
follow the task and the version rules below.

`ewVersion` is not the manifest key, and an `edgeworker` object containing `main` is not an
entry-point declaration. The compiled `main.js` and `bundle.json` must be at the archive root.
Only `edgeworker-version` is universally required; `description`, `bundle-version`, `api-version`,
and `misc` are optional (apart from the defaults above for new files). Preserve existing metadata, including supported `config` and
`dependencies`, unless the confirmed behavior requires a change. Do not invent optional values.

- For a genuinely new EdgeWorker, use the initial version string `"1.0"` unless the user supplied
  another version. Tell the user which initial version will be used and report it after implementation.
- For an existing EdgeWorker, inspect its manifest and show its current version as context. Ask
  for the intended new bundle version before implementation unless the user already supplied it.
  A missing or invalid manifest does not make the EdgeWorker new. Do not infer an increment,
  silently copy the current version, or guess from activation state.
- Distinguish a new local project from a new EdgeWorker: a new directory targeting an existing
  EdgeWorker still requires an explicit intended version.
- Require a nonempty version string, pass it unchanged to the implementer, and do not dispatch
  when the choice is missing or conflicting. Versions are identifiers, not necessarily semantic
  versions. A version must be unique for the target EdgeWorker; even deleted versions cannot be
  reused. Local manifest checks cannot prove remote uniqueness.

## Source Starters

For a new local project, resolve these assets relative to this installed skill and copy only the
shared manifest plus the selected language entry point into the confirmed destination:

| Asset | Destination |
|-------|-------------|
| [Shared manifest](../assets/templates/shared/src/bundle.json) | `src/bundle.json` |
| [JavaScript entry point](../assets/templates/javascript/src/main.js) | `src/main.js` (JavaScript only) |
| [TypeScript entry point](../assets/templates/typescript/src/main.ts) | `src/main.ts` (TypeScript only) |

The starters send a plain-text Hello World response using the documented
[request.respondWith API](https://techdocs.akamai.com/edgeworkers/docs/request-object#respondwith).
Edit the copied files to implement the confirmed behavior and set the supplied version and an
accurate description. Remove or replace the Hello World response and any unused handler when the
task is not Hello World; do not leave a response that bypasses the intended request flow.

Do not copy both entry points or overwrite existing files. For an existing project, edit its
current source and manifest in place; never replace them with the starter. If an expected new
destination already contains files, return the conflict to the caller rather than overwriting.
The source stage creates no tests, package metadata, build scripts, tool configuration, installed
dependencies, or generated output. Tooling remains owned by the tester stage.

## Prerequisites

- A supported Node.js and npm installation.
- JavaScript or TypeScript selected before implementation.

Install all dependencies required by this contract before writing tests. Package
installation is part of scaffolding, not a separate approval gate.

## Key Commands / Workflow

The full tested project contract uses these exact npm script names and command values:

```json
{
  "scripts": {
    "clean": "node scripts/clean.mjs",
    "format": "prettier --write .",
    "format:check": "prettier --check .",
    "lint": "oxlint src test scripts",
    "typecheck": "tsc --project tsconfig.json --noEmit",
    "test": "mocha",
    "compile": "tsc --project tsconfig.build.json",
    "package": "node scripts/package.mjs",
    "build": "npm run clean && npm run compile && npm run package",
    "check": "npm run format:check && npm run lint && npm run typecheck && npm test"
  }
}
```

The script interface and commands are identical for JavaScript and TypeScript. Language-specific
compiler behavior belongs in TypeScript configuration, not in different npm command names.

| Script | Required behavior |
|--------|-------------------|
| `clean` | Remove only generated `build/`, `dist/`, and coverage output. |
| `format` | Apply Prettier to maintained project files. |
| `format:check` | Check Prettier formatting without changing files. |
| `lint` | Run oxlint against `src/`, `test/`, and `scripts/`. |
| `typecheck` | Type-check JavaScript or TypeScript without emitting files. |
| `test` | Run all tests under `test/` with Mocha and official EdgeWorkers mocks. |
| `compile` | Emit deployable JavaScript from `src/` into `build/`. |
| `package` | Copy bundle metadata and package compiled files as `dist/edgeworker.tgz`. |
| `build` | Run `clean`, `compile`, then `package` in that order. |
| `check` | Run format checking, linting, type checking, and tests without creating a bundle. |

Use Node scripts instead of shell-specific `rm`, `cp`, or `tar` commands. `scripts/clean.mjs`
removes generated `build/`, `dist/`, and coverage output. `scripts/package.mjs` copies
`src/bundle.json` to `build/bundle.json`, creates `dist/edgeworker.tgz` from `build/` with the `tar`
npm package, and inspects the archive.

`npm run compile` uses the project-local TypeScript compiler and `tsconfig.build.json` for both
languages. For JavaScript, configure `allowJs` so compilation emits the JavaScript source into
`build/` without changing module paths. For TypeScript, compilation transpiles `.ts` source into
JavaScript under `build/`. Neither variant emits declarations or source maps. `npm run package`
then packages only that compiled output. In both languages, `main.js` and `bundle.json` must be at
the archive root and additional runtime modules retain their relative paths.

Source implementation is complete when the deployable files under `src/` exist and match the
confirmed acceptance criteria, and a dependency-free JSON parse and version check confirms that
the actual manifest's nonempty string `edgeworker-version` matches the supplied version. Record
this check even when tests are declined. It does not prove remote uniqueness or full platform
validity. Source completion does not require tooling, tests, or `npm run check`.

### Deployment-Only Tooling (`TOOLING_ONLY`)

Use this reduced scope when deployment was requested without tests and the project lacks build
tooling. Inspect the existing manifest, lockfile, scripts, source tree, and generated directories
first. Add only missing build scripts and their direct dependencies: the clean/compile/package/build
path, the compiler needed by the project's build configuration, and archive tooling. Create
`scripts/` only when a required build script belongs there and is missing. Do not add test scripts,
test directories, formatting/lint/typecheck tools, Mocha/Babel configuration,
`edgeworkers-mocha-mocks`, Mocha, Sinon, or other test-only dependencies; do not inspect mock package
internals. Preserve unrelated existing tooling and report any deviation from the full tested
contract rather than filling in checks or test tooling that were declined. PREPARE runs the build,
inspects and hashes the archive, and calls Akamai `validateCodeBundle`.

Tested-project completion (tester stage) requires `npm run format` followed by `npm run check`.
A `TOOLING_ONLY` scaffold is complete when required build scripts and direct build dependencies are
present in the manifest and lockfile. It runs no formatting, lint, typecheck, tests, or build
commands; bundle creation and inspection belong to deployment preparation.

## Configuration

Every new project uses this structure:

```text
project-root/
├── src/
│   ├── main.js or main.ts
│   ├── bundle.json
│   └── additional deployable modules
├── test/
│   └── *.test.js or *.test.ts
├── scripts/
│   ├── clean.mjs
│   └── package.mjs
├── build/                 # generated staging directory
├── dist/
│   └── edgeworker.tgz     # generated upload artifact
├── package.json
├── package-lock.json
├── .gitignore
├── .prettierignore
├── .oxlintrc.json
├── .mocharc.yaml
├── babel.config.json
├── register.cjs
├── tsconfig.json
└── tsconfig.build.json
```

Use `"type": "module"` and `"private": true` in `package.json`. The JavaScript and TypeScript
variants contain the same configuration filenames, including both TypeScript configuration files;
the JavaScript variant uses `allowJs` and `checkJs`.

Ignore `node_modules/`, `build/`, `dist/`, and coverage output in Git and Prettier. Keep
`package-lock.json` committed.

Use these deployment and static-check tools in both language variants:

- oxlint as the only linter; do not add ESLint.
- Prettier for formatting.
- TypeScript and `@types/akamai-edgeworkers` for type checking.
- The `tar` npm package for cross-platform archive creation and inspection.

For `TESTS_AND_TOOLING`, also use `edgeworkers-mocha-mocks`, Mocha, Sinon, and the Babel packages
needed to run EdgeWorkers modules and bare built-in imports under Mocha. These test-only dependencies
and configurations are not part of a `TOOLING_ONLY` setup.

Declare packages used directly by project scripts, tests, or configuration as direct development
dependencies even when the mock package also depends on them. Select compatible current versions
and let `package-lock.json` record the resolved versions.

Configure JavaScript projects with `allowJs` and `checkJs`; configure TypeScript projects for `.ts`
source. Both variants use `tsconfig.json` for no-emit checking and `tsconfig.build.json` for build
inputs. Exclude tests and generated directories from deployable compilation.

Tests import the source entry point from `src/main.js` or `src/main.ts`. Configure Mocha and Babel
according to the official `akamai/edgeworkers-unittest` Mocha documentation. Use bare imports for
EdgeWorkers built-ins and resolve them to the installed mock package. Never copy mocks into the
project or import the package's internal `__mocks__` paths directly.

## Testing Contract

The tester stage treats tests as one deliverable per acceptance criterion: write the test, run the
narrowest relevant test, and correct test defects before moving to the next criterion. Do not
defer all tests until the end. Production code is written earlier by the implementer stage.

Test every acceptance criterion plus malformed and missing relevant input, dependency failures,
and the confirmed safe fallback where applicable. For authentication, cover algorithm and claim
boundaries, key selection, forged trust headers, fixed-clock behavior, and failures that must not
leak secret details.

Exercise lifecycle handlers with the official Request or Response mocks. Mock EdgeWorkers built-ins
and subrequests at the boundary and assert that no live network call occurred. Tests must not use
production credentials, external networks, EdgeWorkers sandbox calls, real time, or unseeded
randomness. Restore clocks, stubs, and mocks after each test.

Do not weaken a valid test to make it pass. Correct the smallest production defect, rerun the
relevant test, and then rerun the complete verification workflow. Report each implementation fix.
Syntax checks and unexecuted test files are not test evidence.

A tested project is complete only when tests exist in the project, every acceptance
criterion has passing executable coverage, and the full non-build verification workflow passes.
A `TOOLING_ONLY` scaffold is complete when the required build scripts and direct build dependencies
are present in the manifest and lockfile; it runs no local quality checks. Deployment preparation
runs the full non-build verification workflow only when tests passed. For an untested deployment, it
skips local quality checks but still builds, inspects and hashes the bundle, and calls Akamai
`validateCodeBundle`.

## Troubleshooting

- If a bare EdgeWorkers import resolves to Node.js or fails, compare Babel module resolution with
  the official Mocha mock documentation before changing application imports.
- If TypeScript tests run but the bundle fails, inspect `build/` and the archive for incorrect
  output paths before changing compiler semantics.
- If an existing project differs from this guide, preserve it unless migration was explicitly
  requested. Report the difference instead of silently restructuring it.

## See Also

- https://github.com/akamai/edgeworkers-unittest/tree/main/mocha
- https://techdocs.akamai.com/edgeworkers/docs/code-bundle-format
