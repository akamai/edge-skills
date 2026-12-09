# Overview

This repository helps AI coding assistants build and operate workloads on Edge Compute. It
provides two independent components:

- **Edge Compute skills** give an assistant Akamai-specific product knowledge and workflows for
  selecting, implementing, testing, and safely deploying compute workloads.
- **Edge Skills MCP** gives an MCP-compatible assistant authenticated tools for inspecting
  and managing Akamai resources through Akamai APIs.

Install either component independently. Use both when a skill needs to inspect or change resources
in your Akamai account.

## Getting Started

### Install the skills from the official repo

Install the skills directly from the official [Akamai Edge Skills repository](https://github.com/akamai/edge-skills):

```bash
npx skills add akamai/edge-skills
```

Follow the prompts to choose which skills to install and the agents to install them for.

### Install the skills as a Claude Code plugin

The repository is also a Claude Code plugin marketplace. Add the marketplace akamai/edge-skills, then install the `edge-skills` plugin:

```bash
claude plugin marketplace add akamai/edge-skills
claude plugin install edge-skills@edge-skills
```

Plugin skills are namespaced, for example `/edge-skills:akamai-edgeworkers`. Run
`claude plugin update edge-skills@edge-skills` to pick up a new release. The plugin does not
include `akamai-edge-skills-manager`; Claude Code plugin updates replace it. Use the pack manager only for
skills installed with `npx skills`.

The plugin also registers the Edge Skills MCP server, pinned to the MCP version recorded for the
release and started with `npx`. You do not need to configure it separately in Claude Code; set up
your Akamai credentials as described in the [MCP guide](mcp/README.md).

The plugin in `plugins/edge-skills/` is generated from `skills/` and `pack-manifest.json`.
Do not edit it by hand; see the release steps under [Manage Pack Releases](#manage-pack-releases).

### Install the skills from a Local Copy

Checkout the repository from git locally, and run the npx skills command against the checked out source code

```bash
npx skills add ./
```

### Install the MCP server

The MCP server can be used without the skills. See the
[MCP installation and configuration guide](mcp/README.md#install) for client setup,
requirements, and Akamai credentials.

### Model Recommendation

To help your agent follow the skill guidelines more thoroughly and produce more reliable results,
we recommend using GPT 6.1 Sol or Claude Sonnet 5.5, or later versions of these models.

## Edge Compute Skills

General-purpose coding assistants understand code, but they do not always know which Akamai Edge
Compute product or lifecycle is appropriate for a workload. These skills supply that context and
turn it into repeatable workflows for requirements, implementation, and testing.

Start with the [`akamai-edge-routing` router skill](skills/akamai-edge-routing/SKILL.md). Describe the outcome
you want rather than selecting a product first. The router clarifies the requirements, explains
which Edge Compute service fits, and delegates the work to the appropriate specialist:

| Skill | What it provides |
|-------|------------------|
| [`akamai-edgeworkers`](skills/akamai-edgeworkers/SKILL.md) | Guidance and workflows for building, testing, packaging, deploying, and debugging EdgeWorkers |
| [`akamai-edgekv`](skills/akamai-edgekv/SKILL.md) | Guidance for integrating EdgeKV with EdgeWorkers and managing namespaces, groups, items, and tokens |
| [`akamai-functions`](skills/akamai-functions/SKILL.md) | Guidance and workflows for building, testing, deploying, and managing Spin (WebAssembly) HTTP apps on Akamai Functions |
| [`akamai-edge-skills-manager`](skills/akamai-edge-skills-manager/SKILL.md) | Check and manage tagged releases of installed skills, including status, updates, rollbacks, and MCP version expectations |

The router can also coordinate solutions that use EdgeWorkers and Functions together.

### Choosing EdgeWorkers or Functions
The skills currently provide guidance for:

- **EdgeWorkers** for logic in the CDN request and response path. **EdgeWorkers** handle *how traffic flows*: routing, cache keys, header enforcement, and logic that needs edge request context such as geolocation.

- **Akamai Functions** for Spin (WebAssembly) HTTP applications such as APIs, microservices, and
  data processing.  **Functions** handle *what happens to the data*: API backends, microservices, business rules,
  data transformation, server-side rendering, and calls to AI inference APIs.

An EdgeWorker can call a Function through a property hostname. Functions KV and EdgeKV are
separate stores; neither product can read the other's data.

### Akamai Functions

Akamai Functions runs [Spin](https://spinframework.dev/) applications in Akamai Cloud regions.
Each app has a stable URL (`https://<app-id>.fwf.app`) that persists across deployments and does
not require a CDN property.

**Prerequisites**

Local development (no Akamai account needed):

- Spin 4.0.0 or newer
- A language toolchain: Node.js 22+ (JavaScript/TypeScript), Rust stable with the
  `wasm32-wasip2` target, Go 1.25.5+, or Python 3.10+ (experimental SDK)

Deploy and manage:

- The `aka` Spin plugin, 0.7.6 or newer
- An Akamai Functions login, which is separate from EdgeGrid and `.edgerc`

On macOS and Linux, the skill checks Spin, the `aka` plugin, language toolchains, Rust Wasm
targets, and templates with [`prereqs.sh`](skills/akamai-functions/scripts/prereqs.sh), and
installs only the steps you approve. On Windows, it follows the manual steps in
[`setup.md`](skills/akamai-functions/references/setup.md).

**Supported use cases**

- [API backends and microservices](skills/akamai-functions/references/patterns/api-backend.md)
- [Key-value persistence with Functions KV](skills/akamai-functions/references/patterns/key-value.md)
- [Customer-managed MySQL, PostgreSQL, and Redis](skills/akamai-functions/references/patterns/databases.md)
- [Outbound HTTP, including AI inference APIs and other Functions](skills/akamai-functions/references/patterns/outbound-http.md)
- [Scheduled tasks with cron jobs (Tech Preview)](skills/akamai-functions/references/patterns/scheduled-tasks.md)
- [Property and EdgeWorkers integration](skills/akamai-functions/references/patterns/property-integration.md)

**Workflow**

1. Interview: goal, acceptance criteria, data stores, secrets, and language.
2. Prerequisite check.
3. Design confirmation: components, routes, stores, outbound hosts, and variables, then whether
   to write new unit tests.
4. Scaffolding and implementation, with HTTP tests against `spin up` and optional unit tests.
   Existing unit tests always run.
5. Deployment preparation, then deploy with `spin aka deploy` after explicit approval naming
   the app and account.

Functions has no staging environment. **Every deploy goes live immediately** on the app's stable
URL. Rollback means redeploying a previous source revision.

**Platform constraints**

- HTTP trigger only; no in-memory state is kept between requests.
- Every outbound host must be listed in the component's `allowed_outbound_hosts`.
- Secrets and connection strings are application variables, never source or `spin.toml` defaults.
- `spin up` does not enforce platform limits, so passing local tests does not prove an app fits
  the [quotas and limits](https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits).

**Out of scope**

Account onboarding, team account creation, Property Manager changes, CI/CD setup, Serverless AI,
and managed database provisioning. The skill points to the Akamai techdocs for these.

## Edge Skills MCP

[`akamai-edge-skills-mcp`](mcp/README.md) connects MCP-compatible assistants to Akamai APIs
using your Akamai credentials. It exposes account operations as tools so an assistant can inspect
resources and carry out management workflows instead of only describing commands for you to run.

The MCP server supports tool areas for:

- EdgeWorkers lifecycle and operations, including IDs, versions, validation, activation,
  properties, resource tiers, reports, logging, and revisions
- EdgeKV namespaces, items, access tokens, and permissions

The Akamai Functions skill manages apps directly with the `spin aka` CLI plugin and does not
rely on the MCP server.

See the [MCP documentation](mcp/README.md) for installation, credentials, tool filtering,
configuration, and MCP client examples.


## Manage Pack Releases

### Project and global updater CLI
This updater is for developers who installed the pack with `npx skills` and want to check or
update their installed skills to a tagged release, either for one project or globally. It manages
the skill pack, not your application code or MCP server.

You can ask your AI assistant to use the
[`akamai-edge-skills-manager` skill](skills/akamai-edge-skills-manager/SKILL.md) to guide you through
these operations. If you prefer working directly in a terminal, use the CLI commands below;
the manager skill is not required.

The updater requires Node.js 24 or newer and invokes the pinned `skills@1.9.0` CLI
for installation discovery, adds, and removals. The installer version is independent of pack
release tags; publishing a new pack tag does not require changing it.

Run the updater from the project containing `skills-lock.json`:

```bash
npx --allow-git=all github:akamai/edge-skills status --to v0.1.5
npx --allow-git=all github:akamai/edge-skills update --to v0.1.5 --dry-run
npx --allow-git=all github:akamai/edge-skills update --to v0.1.5 --skill akamai-edge-routing
npx --allow-git=all github:akamai/edge-skills --help
```

Omit `--to` to target the latest stable `vX.Y.Z` tag. Use `--lock /path/to/project/skills-lock.json`
to select another project; skill operations run in that lock file's directory.

Use `--global` for global status and updates, independently of the current project's skills:

```bash
npx --allow-git=all github:akamai/edge-skills status --global
npx --allow-git=all github:akamai/edge-skills update --global --to v0.1.5 --dry-run
npx --allow-git=all github:akamai/edge-skills update --global --to v0.1.5
```

Global scope reads `$XDG_STATE_HOME/skills/.skill-lock.json` when `XDG_STATE_HOME` is set,
otherwise `~/.agents/.skill-lock.json`. It compares global `skillFolderHash` values with the
release's content hashes or Git tree hashes, depending on the recorded hash format. Global
adds and removals pass `-g` to `npx skills`.
`--global` cannot be combined with the project-only `--lock` option. Missing lockfiles are
errors, not a reason to fall back to another scope. Each plan prints its scope and lockfile.

Use `--help` or `-h`, either alone or after `status` or `update`, to see commands, options,
defaults, and examples without fetching a release or running an installer.

`--skill` accepts a non-empty comma-separated list. Status and dry-run output show only the selected
skills, and selective updates never remove other skills. Full updates remove retired skills only
when their lock entries belong to this pack. Same-named skills from another source are reported as
conflicts and block the update before any installer runs; resolve those conflicts manually first.
Missing option values and unknown options are errors.

Status, update, and dry-run output report the MCP package version recorded in the selected release
(the latest stable pack release by default). The updater never installs MCP packages, prompts to
configure MCP, or modifies MCP configuration. Update your MCP configuration manually for all agents;
see the [MCP installation guide](mcp/README.md#install). The `--mcp`, `--skip-mcp`, and `--mcp-only`
options are no longer supported.

### Special notes on the updater

Status and update plans compare **shared per-skill lockfile metadata**, not the contents of
each agent's installed copy. `lockfile hash matches target` means only that the recorded hash
matches the target release's hash. It does not prove installation from that tag or that all
agent copies match it. Separate agent copies can differ even when the shared lock entry matches;
this script does not detect or repair that situation based on matching metadata.

Project lock version 1 uses a legacy hash incompatible with the release's v2 content hash.
For installed pack skills in v1 or unsupported project locks, status reports `comparison
unavailable`, and update (including dry run) stops before making changes. Compare or update
those skills explicitly with `npx skills`; do not treat an algorithm difference as a content change.

In both scopes, updates query `npx skills list --json` for skills whose recorded hashes differ
and for retired skills, then target all existing agents for each of those skills. Different
skills retain their own existing agent placements; skills with identical existing agent sets are
batched into one installer command. The updater never uses automatic agent selection or creates
installations for additional agents. Agent selection is not supported:
`--agent` (including `--agent=<name>`) and `-a` are rejected before fetching or changing anything.
Universal agents share a skill directory, so updating that directory updates its existing
consumers without creating agent-specific folders.

Skills absent from the selected lockfile, or without an existing agent installation, are
reported as skipped. Install new skills or opt in new agents explicitly with `npx skills add`.
Dry runs show the same existing-agent targets as real updates. If installation discovery fails,
the updater stops rather than falling back to automatic selection.

### Preparing for a release

Before tagging a release, run these commands from the pack repository:

```bash
npm run manifest:generate -- --version 0.1.5
npm run manifest:check
npm run plugin:generate
npm run plugin:check
npm test
```

Set the root package version to the release version before checking. `manifest:check` uses that
version to validate the manifest's pack label. Regenerate the manifest after changing skill contents
or the MCP package version, and commit the generated manifest with the release. The check command
fails if the recorded version, hashes, or MCP version do not match the repository contents.
The generator uses the `skills@1.9.0` portable v2 content hash: UTF-8 byte-sorted paths,
NUL-delimited paths and content lengths, and CRLF-to-LF normalization for text files.
It follows the installer's exclusions and in-folder symlink handling. These hashes are not
comparable with legacy v1 content hashes; an algorithm-only mismatch does not prove a content
update is available.

`plugin:generate` rebuilds the Claude Code plugin in `plugins/edge-skills/` from `skills/`
(excluding `akamai-edge-skills-manager`), taking the plugin `version` from the manifest's `pack` label.
Commit the regenerated folder with the release; Claude Code users only receive an update when that
version changes. `plugin:check` fails if the folder does not match `skills/` and the manifest.

Pack operations target Git tags only. After installing from a tag, `npx skills update` remains on
that tag. To deliberately follow the repository's default branch instead, re-add the selected
skill without a ref and then run `npx skills update --project`.

#Adding a new change to the readme#

## Privacy

By using or contributing to this repository, you agree to the
[Akamai Privacy Statement](https://www.akamai.com/legal/privacy-statement).
