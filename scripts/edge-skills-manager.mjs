#!/usr/bin/env node
// Customer-side tool: compares installed skills with a pack release and updates them via `npx skills`.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const REPO = process.env.AGENT_PACK_REPO ?? "akamai/edge-skills";
const REPO_URL = `https://github.com/${REPO}.git`;
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
const SKILLS_PACKAGE = "skills@1.9.0";
const INVOCATION = "npx --allow-git=all github:akamai/edge-skills";

// Normalize supported GitHub repository identifiers and clone URLs for source comparisons.
function normalizeRepoSource(source) {
  if (typeof source !== "string") return null;
  const match = source.match(/^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)?([a-z0-9_.-]+)\/([a-z0-9_.-]+?)(?:\.git)?\/?$/i);
  if (!match || [".", ".."].includes(match[1]) || [".", ".."].includes(match[2])) return null;
  return `${match[1]}/${match[2]}`.toLowerCase();
}

function isPackSource(source) {
  const normalizedSource = normalizeRepoSource(source);
  return normalizedSource !== null && normalizedSource === normalizeRepoSource(REPO);
}

// Uses git (as `npx skills` does) so private repos and anonymous access behave the same as installs.
function git(args, cwd) {
  try {
    return execFileSync("git", args, { cwd, env: GIT_ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    throw new Error(`git ${args[0]} failed: ${String(err.stderr ?? err.message).trim()}`);
  }
}

// Parse CLI options and reject unsupported or conflicting arguments.
function parseArgs(argv) {
  const args = {};
  const values = new Set(["to", "lock", "skill"]);
  const flags = new Set(["global", "dry-run", "help"]);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--agent" || argv[i] === "-a" || argv[i].startsWith("--agent=")) {
      throw new Error("--agent is not supported. Updates target all existing agent installations for each changed skill in the selected scope.");
    }
    const name = argv[i] === "-h" ? "help" : argv[i].slice(2);
    if (argv[i] !== "-h" && (!argv[i].startsWith("--") || (!values.has(name) && !flags.has(name)))) {
      throw new Error(`Unknown option: ${argv[i]}`);
    }
    if (Object.hasOwn(args, name)) throw new Error(`Option --${name} may only be specified once.`);
    if (flags.has(name)) {
      args[name] = true;
      continue;
    }
    const next = argv[i + 1];
    if (!next?.trim() || next.startsWith("-")) throw new Error(`Option --${name} requires a value.`);
    args[name] = argv[++i];
  }
  if (args.skill && args.skill.split(",").some((name) => !name.trim())) {
    throw new Error("--skill requires a comma-separated list of non-empty skill names.");
  }
  if (args.global && args.lock) throw new Error("--global and --lock cannot be combined; --lock selects a project.");
  return args;
}

// Read release metadata from a temporary checkout and remove the checkout afterward.
function fetchManifest(tag, local, global, selected) {
  const dir = mkdtempSync(join(tmpdir(), "edge-skills-"));
  try {
    git(["clone", "--quiet", "--depth", "1", "--branch", tag, REPO_URL, dir]);
    const file = join(dir, "pack-manifest.json");
    if (!existsSync(file)) throw new Error(`Release ${tag} has no pack-manifest.json`);
    const target = JSON.parse(readFileSync(file, "utf8"));
    const treeHashes = {};
    if (global) {
      for (const name of Object.keys(target.skills)) {
        if (selected && !selected.includes(name)) continue;
        if (isPackSource(local[name]?.source) && /^[a-f0-9]{40}$/i.test(local[name].skillFolderHash ?? "")) {
          // Older global locks use Git tree IDs, not the manifest's SHA-256 content hashes.
          treeHashes[name] = git(["rev-parse", `HEAD:skills/${name}`], dir).trim();
        }
      }
    }
    return { target, treeHashes };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Resolve an explicit remote tag or select the latest stable semantic-version tag.
function resolveTag(to) {
  const tags = git(["ls-remote", "--tags", "--refs", REPO_URL])
    .split("\n")
    .map((line) => line.match(/^[a-f0-9]+\s+refs\/tags\/(.+)$/i)?.[1])
    .filter(Boolean);
  if (to && to !== "latest" && to !== true) {
    const tag = String(to).startsWith("v") ? String(to) : `v${to}`;
    if (!tags.includes(tag)) throw new Error(`Release tag ${tag} not found in ${REPO}`);
    return tag;
  }
  const releaseTags = tags.filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
  const key = (t) => t.slice(1).split(".").map(Number);
  releaseTags.sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  if (!releaseTags.length) throw new Error(`No vX.Y.Z release tags found in ${REPO}`);
  return releaseTags[releaseTags.length - 1];
}

// Choose the project or global lockfile and the directory for installer commands.
function resolveScope(args) {
  const globalLock = process.env.XDG_STATE_HOME
    ? join(process.env.XDG_STATE_HOME, "skills", ".skill-lock.json")
    : join(homedir(), ".agents", ".skill-lock.json");
  const lockPath = resolve(args.global ? globalLock : args.lock ?? "skills-lock.json");
  return { global: !!args.global, lockPath, cwd: args.global ? process.cwd() : dirname(lockPath) };
}

// Load installed skill records and their lockfile version.
function readLock(scope) {
  if (!existsSync(scope.lockPath)) {
    const hint = scope.global
      ? "Install global skills with npx skills add <source> --global first."
      : "Run from your project folder or pass --lock <path>.";
    throw new Error(`No lock file at ${scope.lockPath}. ${hint}`);
  }
  const { version, skills } = JSON.parse(readFileSync(scope.lockPath, "utf8"));
  return { version, skills: skills ?? {} };
}

// Compare the selected release with installed skills and return planned changes.
async function plan(args) {
  const scope = resolveScope(args);
  const { version, skills: local } = readLock(scope);
  const selected = args.skill ? args.skill.split(",").map((name) => name.trim()) : null;
  const tag = resolveTag(args.to);
  const { target, treeHashes } = fetchManifest(tag, local, scope.global, selected);
  if (selected) {
    const unknown = selected.filter((name) => !Object.hasOwn(target.skills, name));
    if (unknown.length) throw new Error(`Not in release ${tag}: ${unknown.join(", ")}`);
  }
  const actions = Object.entries(target.skills)
    .filter(([name]) => !selected || selected.includes(name))
    .map(([name, { hash }]) => {
      const have = local[name];
      if (!have) return { name, kind: "skip" };
      if (!isPackSource(have.source)) return { name, kind: "conflict", source: have.source };
      if (!scope.global && version !== 2) {
        const reason = version === 1
          ? "project lock version 1 uses legacy hashes"
          : `unsupported project lock version ${version ?? "(missing)"}`;
        return { name, kind: "unavailable", reason };
      }
      const from = scope.global ? have.skillFolderHash : have.computedHash;
      if (scope.global && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(from ?? "")) {
        throw new Error(`Cannot compare global skill ${name}: missing or unsupported skillFolderHash in ${scope.lockPath}.`);
      }
      const to = treeHashes[name] ?? hash;
      if (from !== to) return { name, kind: "change", from, to };
      return { name, kind: "same" };
    });
  // Only skills from this pack are considered; unrelated installed skills are left alone.
  const removed = selected ? [] : Object.entries(local)
    .filter(([name, s]) => isPackSource(s.source) && !(name in target.skills))
    .map(([name]) => name);
  return { tag, target, actions, removed, cwd: scope.cwd, scope, version, selected, isDefault: !args.to };
}

// Display the release comparison and any MCP version information.
function printPlan({ tag, target, actions, removed, scope, version, isDefault }) {
  console.log(`Scope: ${scope.global ? "global" : "project"} (${scope.lockPath})`);
  console.log(`Target pack ${target.pack} (${tag})${isDefault ? " - latest release; use --to vX.Y.Z for another" : ""}`);
  console.log("Comparison: shared per-skill lockfile metadata only; installed content and per-agent versions are not verified.");
  console.log("Updates target all existing agent installations for each changed skill in this scope.");
  console.log("Skills with identical agent targets are batched into one installer command.");
  const short = (h) => h?.slice(0, 8);
  for (const a of actions) {
    if (a.kind === "same") console.log(`  =  ${a.name}  lockfile hash matches target`);
    else if (a.kind === "skip") console.log(`  -  ${a.name}  not recorded in lockfile; skipped`);
    else if (a.kind === "conflict") console.log(`  !  ${a.name}  conflict: installed from ${a.source}`);
    else if (a.kind === "unavailable") console.log(`  ?  ${a.name}  comparison unavailable: ${a.reason}`);
    else console.log(`  ~  ${a.name}  lockfile hash ${short(a.from)} -> ${short(a.to)}`);
  }
  for (const name of removed) {
    const outcome = !scope.global && version !== 2 ? "removal blocked: unsupported project lock version" : "will be removed";
    console.log(`  -  ${name}  not in this release (${outcome})`);
  }
  if (target.mcp) {
    console.log(`  MCP version for this release: ${target.mcp.package}@${target.mcp.version}`);
    console.log("  Update your MCP configuration manually for all agents. This script never changes MCP configuration.");
  }
}

// Run a skills CLI operation in the target project or current global-scope directory.
function runSkills(cliArgs, cwd) {
  const res = spawnSync("npx", ["--yes", SKILLS_PACKAGE, ...cliArgs], { stdio: "inherit", cwd });
  if (res.status !== 0) throw new Error(`npx skills ${cliArgs[0]} failed`);
}

// `skills list --json` returns display names, while --agent requires CLI identifiers.
function agentId(name) {
  const aliases = {
    AiderDesk: "aider-desk",
    "Autohand Code CLI": "autohand-code",
    "IBM Bob": "bob",
    "Code Studio": "codestudio",
    "Cortex Code": "cortex",
    "Deep Agents": "deepagents",
    "Devin for Terminal": "devin",
    "Grok Build": "grok",
    "Kilo Code": "kilo",
    "Roo Code": "roo",
    "Rovo Dev": "rovodev",
  };
  const id = Object.hasOwn(aliases, name) ? aliases[name] : name.toLowerCase().replace(/[ .]+/g, "-");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
    throw new Error(`Unsupported agent name in skills list: ${name}`);
  }
  return id;
}

// Find changed or retired skills that are installed in the selected scope.
function existingOperations(p) {
  const scope = p.scope.global ? ["--global"] : [];
  const res = spawnSync("npx", ["--yes", SKILLS_PACKAGE, "list", "--json", ...scope], {
    cwd: p.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  });
  if (res.error || res.status !== 0) {
    throw new Error(`npx skills list failed: ${res.error?.message ?? res.stderr?.trim() ?? res.status}`);
  }
  let installed;
  try {
    installed = JSON.parse(res.stdout);
  } catch (err) {
    throw new Error(`Invalid JSON from npx skills list: ${err.message}`);
  }
  if (!Array.isArray(installed) || installed.some((s) =>
    !s || typeof s.name !== "string" || !["global", "project"].includes(s.scope) ||
    !Array.isArray(s.agents) || s.agents.some((a) => typeof a !== "string" || !a.trim()))) {
    throw new Error("Invalid installation inventory from npx skills list.");
  }
  const operations = [];
  const grouped = new Map();
  const candidates = [
    ...p.actions.filter((a) => a.kind === "change").map((a) => ({ name: a.name, command: "add" })),
    ...p.removed.map((name) => ({ name, command: "remove" })),
  ];
  for (const { name, command } of candidates) {
    const agents = [...new Set(installed
      .filter((s) => s.name === name && isPackSource(s.source) &&
        s.scope === (p.scope.global ? "global" : "project") && typeof s.path === "string" &&
        existsSync(join(s.path, "SKILL.md")))
      .flatMap((s) => s.agents.map(agentId)))];
    if (!agents.length) {
      console.log(`  -  ${name}  skipped: no existing installation.`);
      continue;
    }
    const key = JSON.stringify([command, [...agents].sort()]);
    let operation = grouped.get(key);
    if (!operation) {
      operation = { names: [], command, agents };
      grouped.set(key, operation);
      operations.push(operation);
    }
    operation.names.push(name);
  }
  for (const { names, command, agents } of operations) {
    console.log(`  ${command === "add" ? "Update" : "Remove"} ${names.join(", ")} for existing agents: ${agents.join(", ")}`);
  }
  return operations;
}

// Validate the plan, support dry runs, then apply updates and removals.
async function update(args) {
  const p = await plan(args);
  printPlan(p);
  const conflicts = p.actions.filter((a) => a.kind === "conflict");
  if (conflicts.length) {
    throw new Error(`Refusing to overwrite skills from another source: ${conflicts.map((a) => a.name).join(", ")}. Resolve these conflicts explicitly before updating.`);
  }
  const unavailable = p.actions.filter((a) => a.kind === "unavailable");
  if (unavailable.length) {
    throw new Error(`Cannot update: hash comparison unavailable for ${unavailable.map((a) => a.name).join(", ")}. Compare or update these skills explicitly with npx skills.`);
  }
  if (!p.scope.global && p.version !== 2 && p.removed.length) {
    throw new Error(`Cannot remove retired skills: unsupported project lock version ${p.version ?? "(missing)"}. Manage these skills explicitly with npx skills.`);
  }
  const changing = p.actions.filter((a) => a.kind === "change").map((a) => a.name);
  if (!changing.length && !p.removed.length) {
    if (!p.actions.some((a) => a.kind === "same")) {
      console.log("None of the selected skills are recorded in the lockfile; nothing to update.");
      if (args["dry-run"]) console.log("Dry run: no changes made.");
      return;
    }
    return console.log(args["dry-run"] ? "Dry run: no changes made." : "Selected lockfile hashes match this release; no changes made. Per-agent installations were not verified.");
  }
  const operations = existingOperations(p);
  if (args["dry-run"]) return console.log("Dry run: no changes made.");
  if (!operations.length) return console.log("No existing agent installations to update.");
  if (p.selected && changing.length) {
    console.log(`\nPartial pack: only ${changing.join(", ")} will move to ${p.tag}; other skills stay on their current release.`);
  }
  const scope = args.global ? ["-g"] : [];
  for (const { names, command, agents } of operations) {
    const source = command === "add" ? [`${REPO}#${p.tag}`] : [];
    const skills = names.flatMap((name) => ["--skill", name]);
    runSkills([command, ...source, ...skills, "-y", ...scope, "--agent", ...agents], p.cwd);
  }
}

const HELP = `Usage: ${INVOCATION} <command> [options]

Commands:
  status                 Compare shared lockfile metadata with a release; never modifies skills.
  update                 Update existing installations and remove retired pack skills.

Options:
  --to <tag|latest>       Target release tag (default: latest stable vX.Y.Z tag).
  --skill <a,b>           Select comma-separated skills; leave other skills untouched.
  --global               Use global skills instead of the current project.
  --lock <path>          Select a project lockfile; run changes in its directory.
                         Cannot be combined with --global.
  --dry-run              Preview an update without changing skills.
  -h, --help             Show this help without fetching or installing anything.

Project scope (default) reads ./skills-lock.json.
Global scope reads $XDG_STATE_HOME/skills/.skill-lock.json when XDG_STATE_HOME is set,
otherwise ~/.agents/.skill-lock.json. Global updates pass -g to npx skills.
Comparisons use shared per-skill lockfile metadata, not verified per-agent state.
Project lock v1 or unsupported versions cannot be compared; updates are blocked.
A matching hash does not prove installation from the target tag or matching agent copies.
Updates target all existing agents for each changed skill in the selected scope.
Skills with identical agent targets are batched into one installer command.
Agent selection is not supported; --agent is rejected.
Updates discover existing per-skill agents with npx skills list --json.
Missing skills/agent installations are skipped; updates never opt in new agents.

Examples:
  ${INVOCATION} status --global
  ${INVOCATION} update --global --to v1.2.3 --dry-run
  ${INVOCATION} update --skill akamai-edge-routing
  ${INVOCATION} status --lock /path/to/project/skills-lock.json

MCP versions are reported only. Update MCP configuration manually for all agents.
`;

// Parse the command, show help when requested, and dispatch to status or update.
async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (cmd === "--help" || cmd === "-h" || args.help) {
    console.log(HELP);
    return;
  }
  const run = { status: async () => printPlan(await plan(args)), update: () => update(args) }[cmd];
  if (!run) {
    console.log(HELP);
    process.exit(cmd ? 1 : 0);
  }
  await run();
}
main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
