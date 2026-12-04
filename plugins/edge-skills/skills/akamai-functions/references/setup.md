# Functions Toolchain Setup

<!-- Docs:
https://spinframework.dev/v4/install
https://techdocs.akamai.com/akamai-functions/docs/quickstart
https://techdocs.akamai.com/akamai-functions/docs/aka-command-reference
-->

## Applies When

Use this guide before scaffolding, building, running, or deploying a Spin application, and when
a `spin` or `spin aka` command fails because a tool, plugin, template, or toolchain is missing or
incompatible.

## Overview

Local development needs the Spin CLI, a language toolchain, and the Spin templates. Deploying and
managing apps also needs the `aka` plugin and an Akamai Functions login (see
`management.md`). No Akamai account is needed to build and run locally.

This pack was written against Spin 4.x and `aka` plugin 0.7.6, which requires Spin 4.0.0 or newer.
The script treats `aka` 0.7.6 as the minimum.

## Prerequisites

Detection commands (version checks, `spin templates list`) run without approval. Before any
install or upgrade — Spin, the `aka` plugin, templates, Rust targets, Go, Node.js, or Python — show
the user what is missing or outdated and the exact commands, and run them only after the user
explicitly accepts. Accepting one install does not approve others; pass only approved steps to
`scripts/prereqs.sh install --steps`. Commands that need `sudo` or an
interactive installer must be run by the user.

## Key Commands / Workflow

### Scripted Check and Install (macOS and Linux)

Run as soon as the component languages are confirmed, once per distinct language. A
multi-language app needs every check to pass. For a static frontend built with npm, run the `js`
check for Node.js; it also reports the `http-js` template, which a static frontend does not need.
Run from the project directory (the directory with `spin.toml`), or from the workspace root for a
new app, so the script can read the project's `spin.toml`. Invoke it with `bash` and the absolute
path of this skill's `scripts/prereqs.sh`, shown below as `<SKILL_DIR>`. The skill is often
installed outside the workspace, and the executable bit may not survive installation.
`<language>` is `js`, `ts`, `rust`, `go`, or `python`.

1. `bash <SKILL_DIR>/scripts/prereqs.sh check <language> [--aka] [--wizer]` reports Spin, the
   language toolchain, Rust Wasm targets, and templates, plus the `aka` plugin with `--aka`. It
   changes nothing. Add `--aka` when the session will log in, deploy, or manage apps. Add
   `--wizer` for a Rust design that uses `patterns/build-time-data.md`; it also checks the
   `wizer` CLI and the `wasm32-wasip1` target, and is implied when the project's `spin.toml` or
   `build.sh` mentions wizer. JavaScript and TypeScript need no flag. Exit `0` means
   ready; exit `1` prints an install plan with the exact commands per step.
2. Show the plan and ask the user to approve steps. Then run
   `bash <SKILL_DIR>/scripts/prereqs.sh install <language> --steps <step,...>` with only the
   approved steps. It skips steps already satisfied, never uses `sudo`, and re-checks each step
   after installing.
3. The script's `PATH` changes do not reach your shell. Installing rustup, or installing Spin
   without Homebrew (into `~/.local/bin`), ends with the `PATH` command to run. Steps
   marked `SHELL` mean the tool is installed but not on `PATH`. Run that command in your own
   shell, then rerun the check. The rustup installer adds itself to the user's shell profiles;
   for `~/.local/bin`, tell the user to add the `PATH` line to their shell profile so it persists.
4. Steps marked `MANUAL` (no Homebrew, a tool installed by another manager or shadowing
   Homebrew's on `PATH`, missing `git`, `curl`, or macOS Command Line Tools, a missing Linux venv
   package, or a non-Homebrew Spin older than 4.0.0) must be run by the user. Rerun the check
   afterward.
5. If a step still fails after install, check `PATH` order: an older binary may shadow the new
   one. Use the Troubleshooting section below.

The check confirms templates are installed, not that they are current. If a generated project
uses an older SDK (see Troubleshooting), run the templates install command from the manual steps.

The script implements the manual steps below. Use them on Windows or when the script fails.

### Manual Steps

1. Check Spin: `spin --version`. Require 4.0.0 or newer.
   - macOS or Linux with Homebrew: `brew tap spinframework/tap` then
     `brew install spinframework/tap/spin`. `brew install spin` installs a different product.
   - Installer script: `curl -fsSL https://spinframework.dev/downloads/install.sh | bash`, then
     `mkdir -p ~/.local/bin && mv spin ~/.local/bin/` and add `~/.local/bin` to `PATH`. The
     installer also installs templates for every language and the `cloud` plugin.
   - Windows: download the latest release from https://github.com/spinframework/spin/releases.
   - Upgrade Homebrew installs with `brew upgrade spinframework/tap/spin`.
2. Only when the next step runs a `spin aka` command (login, deploy, or management), check the
   `aka` plugin: `spin aka --version`. Scaffolding, building, and `spin up` do not need it.
   - Install: `spin plugins update` then `spin plugins install aka --yes`.
   - Upgrade: `spin plugins update` then `spin plugins upgrade aka --yes`.
3. Check the language toolchain:

   | Language | Check | Requirement |
   |----------|-------|-------------|
   | JavaScript / TypeScript | `node --version` | Node.js 22 or newer with npm |
   | Rust | `rustup target list --installed` | Current stable Rust; `wasm32-wasip2` target. If the generated `spin.toml` build command targets `wasm32-wasip1`, add that target too. Build-time data snapshots also need `wasm32-wasip1` and `wizer --version` (`cargo install wizer --all-features`) |
   | Go | `go version` | Go 1.25.5 or newer; `componentize-go` declared as a `tool` in `go.mod`. TinyGo is not needed |
   | Python | `python3 --version` | Python 3.10 or newer; a virtual environment with the template's `requirements.txt` installed |

4. Check templates by scaffolding (see `project-layout.md`). If `spin new -E akamai-functions`
   reports a missing template, install the templates for the language and retry:
   - Rust and Go: `spin templates install --git https://github.com/spinframework/spin --upgrade`
   - JavaScript and TypeScript: `spin templates install --git https://github.com/spinframework/spin-js-sdk --upgrade`
   - Python: `spin templates install --git https://github.com/spinframework/spin-python-sdk --upgrade`
   - Multi-component apps (`http-empty`) and static frontends (`static-fileserver`): the Rust and
     Go command above, even when no component uses Rust or Go.
   List installed templates with `spin templates list`. `spin add` uses only installed
   templates, so a multi-component app needs the templates for every component language
   installed before scaffolding.

## Configuration

- `SPIN_AKA_ACCESS_TOKEN` supplies a personal access token for non-interactive login. See
  `management.md`.
- `SPIN_ALWAYS_BUILD` makes `spin aka deploy` build first. Do not set it for approved deploys; the
  deployer deploys the artifacts it prepared.

## Troubleshooting

- `spin aka` reports an incompatible Spin version: upgrade Spin to 4.x, then run
  `spin plugins update` and `spin plugins upgrade aka --yes`.
- Several `spin` binaries installed: `which spin` and `spin --version` show which one runs. Remove
  stale Cargo installs with `cargo uninstall spin-cli`.
- Rust `can't find crate for core` or a missing target note: add the target named in the error.
- Python `externally-managed-environment`: create and activate a virtual environment.
- Go template emits a TinyGo build command or imports `github.com/spinframework/spin/sdk/go/v2`:
  the Akamai techdocs quickstart still shows that older path. Spin 4 uses
  `github.com/spinframework/spin-go-sdk/v3` with `go tool componentize-go build`. Tell the user
  about the difference before changing a generated project.

## See Also

- https://spinframework.dev/v4/install
- https://spinframework.dev/v4/managing-plugins
- https://spinframework.dev/v4/managing-templates
- https://techdocs.akamai.com/akamai-functions/docs/quickstart
