import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "example/edge-skills";
const SKILLS_PACKAGE = "skills@1.9.0";
const manifest = {
  pack: "1.2.3",
  skills: { alpha: { hash: "new-alpha" }, beta: { hash: "new-beta" } },
  mcp: { package: "@example/mcp", version: "1.0.0" },
};
const installed = {
  alpha: { source: REPO, computedHash: "old-alpha" },
  beta: { source: REPO, computedHash: "old-beta" },
  retired: { source: REPO, computedHash: "old-retired" },
};
const globalManifest = {
  ...manifest,
  skills: { alpha: { hash: "1".repeat(64) }, beta: { hash: "2".repeat(64) } },
};
const globalInstalled = {
  alpha: { source: REPO, skillFolderHash: "3".repeat(64) },
  beta: { source: REPO, skillFolderHash: "2".repeat(64) },
  retired: { source: REPO, skillFolderHash: "4".repeat(64) },
};

function fixture(t, skills = installed, target = manifest, {
  xdg = false,
  globalSkills = globalInstalled,
  projectVersion = 2,
  remoteRefs = "abc\trefs/tags/v1.2.3",
} = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pack-test-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  const project = join(dir, "project");
  const other = join(dir, "other");
  const home = join(dir, "home");
  const state = join(dir, "state");
  const globalLock = xdg ? join(state, "skills", ".skill-lock.json") : join(home, ".agents", ".skill-lock.json");
  mkdirSync(home);
  mkdirSync(dirname(globalLock), { recursive: true });
  writeFileSync(globalLock, JSON.stringify({ version: 3, skills: globalSkills }));
  for (const path of [bin, project, other]) mkdirSync(path);
  for (const path of [project, other]) {
    writeFileSync(join(path, "skills-lock.json"), JSON.stringify({ version: projectVersion, skills }));
  }
  const callsPath = join(dir, "calls.jsonl");
  const inventoryPath = join(dir, "inventory.json");
  const agentRoot = join(dir, "agent-installations");
  mkdirSync(agentRoot);
  const skillPath = join(dir, "existing-skill");
  mkdirSync(skillPath);
  writeFileSync(join(skillPath, "SKILL.md"), "# Existing skill\n");
  const gitCallsPath = join(dir, "git-calls.jsonl");
  writeFileSync(join(bin, "git"), `#!/usr/bin/env node
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
appendFileSync(process.env.TEST_GIT_CALLS, JSON.stringify(args) + "\\n");
if (args[0] === "ls-remote") {
  const refs = process.env.TEST_REMOTE_REFS.split("\\n");
  console.log(refs.filter((ref) => ref.includes("refs/tags/")).join("\\n"));
}
else if (args[0] === "rev-parse") {
  if (args[1] === "HEAD:skills/alpha") console.log("1".repeat(40));
  else if (args[1] === "HEAD:skills/beta") console.log("2".repeat(40));
  else process.exit(1);
}
else if (args[0] === "clone") {
  writeFileSync(join(args[args.length - 1], "pack-manifest.json"), process.env.TEST_MANIFEST);
} else process.exit(1);
`, { mode: 0o755 });
  writeFileSync(join(bin, "npx"), `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
appendFileSync(process.env.TEST_CALLS, JSON.stringify({ args, cwd: process.cwd() }) + "\\n");
if (args[2] === "list") {
  if (existsSync(process.env.TEST_INVENTORY)) {
    const inventory = JSON.parse(readFileSync(process.env.TEST_INVENTORY, "utf8"));
    if (inventory.error) {
      console.error(inventory.error);
      process.exit(1);
    }
    console.log(typeof inventory === "string" ? inventory : JSON.stringify(inventory));
  } else {
    const global = args.includes("--global");
    const lock = global ? process.env.TEST_GLOBAL_LOCK : join(process.cwd(), "skills-lock.json");
    const skills = JSON.parse(readFileSync(lock, "utf8")).skills;
    console.log(JSON.stringify(Object.entries(skills).map(([name, skill]) => ({
      name, source: skill.source, scope: global ? "global" : "project",
      agents: ["Claude Code"], path: process.env.TEST_SKILL_PATH,
    }))));
  }
} else if (args[2] === "add") {
  const index = args.indexOf("--agent");
  const agents = index < 0 ? ["claude-code", "aider-desk", "promptscript"] : args.slice(index + 1);
  const names = args.flatMap((arg, i) => arg === "--skill" ? [args[i + 1]] : []);
  for (const name of names) {
    for (const agent of agents) {
      const path = join(process.env.TEST_AGENT_ROOT, agent, name);
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, "SKILL.md"), "# Updated skill\\n");
    }
  }
}
`, { mode: 0o755 });
  // Fake executables are ES modules independently of the caller's project configuration.
  writeFileSync(join(bin, "package.json"), '{"type":"module"}');
  const readCalls = (path) => existsSync(path)
    ? readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line))
    : [];
  return {
    project,
    other,
    globalLock,
    skillPath,
    agentRoot,
    inventory: (entries) => writeFileSync(inventoryPath, JSON.stringify(entries)),
    calls: () => readCalls(callsPath).filter((call) => call.args[2] !== "list"),
    listCalls: () => readCalls(callsPath).filter((call) => call.args[2] === "list"),
    gitCalls: () => readCalls(gitCallsPath),
    run: (...args) => spawnSync(process.execPath, [join(ROOT, "scripts/edge-skills-manager.mjs"), ...args], {
      cwd: project,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        HOME: home,
        USERPROFILE: home,
        XDG_STATE_HOME: xdg ? state : "",
        AGENT_PACK_REPO: REPO,
        TEST_CALLS: callsPath,
        TEST_GIT_CALLS: gitCallsPath,
        TEST_REMOTE_REFS: remoteRefs,
        TEST_MANIFEST: JSON.stringify(target),
        TEST_INVENTORY: inventoryPath,
        TEST_GLOBAL_LOCK: globalLock,
        TEST_SKILL_PATH: skillPath,
        TEST_AGENT_ROOT: agentRoot,
      },
    }),
  };
}

for (const args of [[], ["--help"], ["-h"], ["status", "--help"], ["status", "-h"], ["update", "--help"], ["update", "-h"]]) {
  test(`${args.join(" ") || "no command"} shows help without fetching or installing`, (t) => {
    const f = fixture(t);
    const result = f.run(...args);
    assert.equal(result.status, 0, result.stderr);
    for (const text of ["Commands:", "status", "update", "--global", "--lock", "--to", "--skill", "--agent", "--dry-run", "--help", "XDG_STATE_HOME", "Examples:"]) {
      assert.ok(result.stdout.includes(text), text);
    }
    assert.match(result.stdout, /Usage: npx --allow-git=all github:akamai\/edge-skills/);
    assert.match(result.stdout, /Agent selection is not supported; --agent is rejected/);
    assert.match(result.stdout, /shared per-skill lockfile metadata, not verified per-agent state/);
    assert.doesNotMatch(result.stdout, /node .*scripts\/pack\.mjs|--agent <name>|--agent claude-code|Common agent CLI IDs/);
    assert.deepEqual(f.gitCalls(), []);
    assert.deepEqual(f.calls(), []);
    assert.deepEqual(f.listCalls(), []);
  });
}

for (const args of [[], ["--to", "latest"]]) {
  test(`latest stable selection filters prereleases and sorts numerically (${args.join(" ") || "default"})`, (t) => {
    const f = fixture(t, installed, { ...manifest, pack: "0.10.0" }, {
      remoteRefs: [
        "abc\trefs/tags/v0.10.0",
        "abc\trefs/tags/v0.9.0",
        "abc\trefs/tags/v1.0.0-rc1",
        "abc\trefs/tags/foo",
      ].join("\n"),
    });
    const result = f.run("status", ...args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Target pack 0\.10\.0 \(v0\.10\.0\)/);
    const gitCalls = f.gitCalls();
    assert.equal(gitCalls.length, 2);
    assert.deepEqual(gitCalls[0], ["ls-remote", "--tags", "--refs", "https://github.com/example/edge-skills.git"]);
    assert.deepEqual(gitCalls[1].slice(0, -1), [
      "clone", "--quiet", "--depth", "1", "--branch", "v0.10.0", "https://github.com/example/edge-skills.git",
    ]);
    assert.deepEqual(f.calls(), []);
    assert.deepEqual(f.listCalls(), []);
  });
}

test("explicit targets must match an advertised tag, not a branch", (t) => {
  const f = fixture(t, installed, manifest, { remoteRefs: "abc\trefs/heads/v1.2.4" });
  const result = f.run("status", "--to", "1.2.4");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Release tag v1.2.4 not found/);
  assert.deepEqual(f.gitCalls(), [["ls-remote", "--tags", "--refs", "https://github.com/example/edge-skills.git"]]);
  assert.deepEqual(f.calls(), []);
});

for (const version of [1, 3, null, "missing"]) {
  test(`project lock version ${version} reports unavailable comparisons and blocks updates`, (t) => {
    const skills = {
      alpha: { source: REPO, computedHash: "new-alpha" },
      beta: { source: REPO, computedHash: "old-beta" },
      retired: installed.retired,
    };
    const f = fixture(t, skills, manifest, { projectVersion: version });
    if (version === "missing") {
      writeFileSync(join(f.project, "skills-lock.json"), JSON.stringify({ skills }));
    }
    const status = f.run("status");
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, /alpha\s+comparison unavailable/);
    assert.match(status.stdout, /beta\s+comparison unavailable/);
    assert.match(status.stdout, version === 1 ? /version 1 uses legacy hashes/ : /unsupported project lock version/);
    assert.doesNotMatch(status.stdout, /lockfile hash (matches target|old-beta)/);
    assert.match(status.stdout, /retired.*removal blocked: unsupported project lock version/);
    for (const suffix of [[], ["--dry-run"]]) {
      const update = f.run("update", ...suffix);
      assert.equal(update.status, 1);
      assert.match(update.stderr, /Cannot update: hash comparison unavailable for alpha, beta/);
      assert.doesNotMatch(update.stdout, /None of the selected skills|hashes match this release/);
    }
    assert.deepEqual(f.listCalls(), []);
    assert.deepEqual(f.calls(), []);
  });
}

for (const version of [1, 3, null, "missing"]) {
  test(`retired-only project lock version ${version} blocks removals`, (t) => {
    const skills = { retired: installed.retired };
    const f = fixture(t, skills, manifest, { projectVersion: version });
    if (version === "missing") {
      writeFileSync(join(f.project, "skills-lock.json"), JSON.stringify({ skills }));
    }
    const status = f.run("status");
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, /retired.*removal blocked: unsupported project lock version/);
    for (const suffix of [[], ["--dry-run"]]) {
      const update = f.run("update", ...suffix);
      assert.equal(update.status, 1);
      assert.match(update.stderr, /Cannot remove retired skills: unsupported project lock version/);
      assert.doesNotMatch(update.stdout, /will be removed|Remove retired for existing agents/);
    }
    assert.deepEqual(f.listCalls(), []);
    assert.deepEqual(f.calls(), []);
    assert.deepEqual(readdirSync(f.agentRoot), []);
  });
}

test("retired-only v2 project lock permits removals", (t) => {
  const f = fixture(t, { retired: installed.retired });
  const result = f.run("update");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /retired.*will be removed/);
  assert.deepEqual(f.calls(), [{
    args: ["--yes", SKILLS_PACKAGE, "remove", "--skill", "retired", "-y", "--agent", "claude-code"],
    cwd: f.project,
  }]);
});

test("v1 project lock checks only selected pack skills and preserves source conflicts", (t) => {
  const f = fixture(t, {
    alpha: installed.alpha,
    beta: { source: "another/pack", computedHash: "new-beta" },
    retired: installed.retired,
  }, manifest, { projectVersion: 1 });
  const selected = f.run("status", "--skill", "alpha");
  assert.equal(selected.status, 0, selected.stderr);
  assert.match(selected.stdout, /alpha\s+comparison unavailable/);
  assert.doesNotMatch(selected.stdout, /beta|retired/);
  const conflict = f.run("update", "--skill", "beta");
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /Refusing to overwrite.*beta/);
  assert.deepEqual(f.listCalls(), []);
  assert.deepEqual(f.calls(), []);
});

for (const [lockSource, inventorySource] of [
  ["git@github.com:example/edge-skills.git", "https://github.com/example/edge-skills"],
  ["https://github.com/example/edge-skills.git", "ssh://git@github.com/example/edge-skills"],
]) {
  test(`normalizes GitHub source URLs in lock and installation inventory (${lockSource})`, (t) => {
    const skills = {
      alpha: { source: lockSource, computedHash: "old-alpha" },
      beta: installed.beta,
      retired: { source: lockSource, computedHash: "old-retired" },
    };
    const f = fixture(t, skills);
    f.inventory([
      { name: "alpha", source: inventorySource, scope: "project", path: f.skillPath, agents: ["Claude Code"] },
      { name: "retired", source: inventorySource, scope: "project", path: f.skillPath, agents: ["Claude Code"] },
    ]);

    const status = f.run("status", "--skill", "alpha");
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, /alpha\s+lockfile hash old-alph -> new-alph/);
    assert.doesNotMatch(status.stdout, /conflict/);

    const update = f.run("update");
    assert.equal(update.status, 0, update.stderr);
    assert.deepEqual(f.calls(), [
      { args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "alpha", "-y", "--agent", "claude-code"], cwd: f.project },
      { args: ["--yes", SKILLS_PACKAGE, "remove", "--skill", "retired", "-y", "--agent", "claude-code"], cwd: f.project },
    ]);
  });
}

for (const xdg of [false, true]) {
  test(`global status and dry-run use only the global lock (XDG: ${xdg})`, (t) => {
    const f = fixture(t, installed, globalManifest, { xdg });
    rmSync(join(f.project, "skills-lock.json"));
    for (const args of [["status", "--global"], ["update", "--global", "--dry-run"]]) {
      const result = f.run(...args);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes(`Scope: global (${f.globalLock})`));
      assert.match(result.stdout, /alpha\s+lockfile hash 33333333 -> 11111111/);
      assert.match(result.stdout, /beta\s+lockfile hash matches target/);
      assert.match(result.stdout, /retired.*will be removed/);
    }
    assert.deepEqual(f.calls(), []);
  });

  test(`global update scopes both adds and removals (XDG: ${xdg})`, (t) => {
    const f = fixture(t, installed, globalManifest, { xdg });
    const projectBefore = readFileSync(join(f.project, "skills-lock.json"), "utf8");
    const result = f.run("update", "--global");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(f.calls(), [
      { args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "alpha", "-y", "-g", "--agent", "claude-code"], cwd: f.project },
      { args: ["--yes", SKILLS_PACKAGE, "remove", "--skill", "retired", "-y", "-g", "--agent", "claude-code"], cwd: f.project },
    ]);
    assert.equal(readFileSync(join(f.project, "skills-lock.json"), "utf8"), projectBefore);
  });
}

test("global Git tree hashes are compared against release trees, not content hashes", (t) => {
  const f = fixture(t, installed, globalManifest, { globalSkills: {
    alpha: { source: "git@github.com:example/edge-skills.git", skillFolderHash: "1".repeat(40) },
    beta: { source: "ssh://git@github.com/example/edge-skills.git", skillFolderHash: "3".repeat(40) },
  } });
  f.inventory(["alpha", "beta"].map((name) => ({
    name,
    source: "https://github.com/example/edge-skills.git",
    scope: "global",
    path: f.skillPath,
    agents: ["Claude Code"],
  })));
  const result = f.run("update", "--global");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /alpha\s+lockfile hash matches target/);
  assert.match(result.stdout, /beta\s+lockfile hash 33333333 -> 22222222/);
  assert.deepEqual(f.calls(), [
    { args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "beta", "-y", "-g", "--agent", "claude-code"], cwd: f.project },
  ]);
  assert.equal(f.gitCalls().filter((args) => args[0] === "rev-parse").length, 2);
});

test("matching global content and tree hashes produce no installer calls", (t) => {
  const f = fixture(t, installed, globalManifest, { globalSkills: {
    alpha: { source: REPO, skillFolderHash: "1".repeat(64) },
    beta: { source: REPO, skillFolderHash: "2".repeat(40) },
    unrelated: { source: "another/pack", skillFolderHash: "4".repeat(64) },
  } });
  const result = f.run("update", "--global");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Selected lockfile hashes match this release/);
  assert.doesNotMatch(result.stdout, /unrelated/);
  assert.deepEqual(f.calls(), []);
});

test("global update skips missing skills without removing unrelated skills", (t) => {
  const f = fixture(t, installed, globalManifest, { globalSkills: {
    beta: globalInstalled.beta,
    unrelated: { source: "another/pack", skillFolderHash: "4".repeat(64) },
  } });
  const result = f.run("update", "--global");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /alpha\s+not recorded in lockfile; skipped/);
  assert.doesNotMatch(result.stdout, /unrelated/);
  assert.deepEqual(f.calls(), []);
});

test("global selective updates ignore other skills and removals", (t) => {
  const f = fixture(t, installed, globalManifest, { globalSkills: {
    ...globalInstalled,
    beta: { source: "another/pack", skillFolderHash: "2".repeat(40) },
  } });
  const result = f.run("update", "--global", "--skill", "alpha");
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /beta|retired/);
  assert.deepEqual(f.calls(), [
    { args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "alpha", "-y", "-g", "--agent", "claude-code"], cwd: f.project },
  ]);
});

test("global source conflicts and unsupported hashes block installer calls", (t) => {
  const f = fixture(t, installed, globalManifest);
  for (const [alpha, error] of [
    [{ source: "another/pack", skillFolderHash: "1".repeat(64) }, /Refusing to overwrite.*alpha/],
    [{ source: REPO }, /Cannot compare global skill alpha/],
    [{ source: REPO, skillFolderHash: "invalid" }, /Cannot compare global skill alpha/],
  ]) {
    writeFileSync(f.globalLock, JSON.stringify({ skills: { alpha } }));
    const result = f.run("update", "--global");
    assert.equal(result.status, 1);
    assert.match(result.stderr, error);
  }
  assert.deepEqual(f.calls(), []);
});

test("global scope rejects a project lock override before fetching", (t) => {
  const f = fixture(t);
  const result = f.run("update", "--global", "--lock", join(f.other, "skills-lock.json"));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--global and --lock cannot be combined/);
  assert.deepEqual(f.gitCalls(), []);
  assert.deepEqual(f.calls(), []);
});

test("missing global lock fails without falling back to project scope", (t) => {
  const f = fixture(t);
  rmSync(f.globalLock);
  const result = f.run("status", "--global");
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(f.globalLock));
  assert.match(result.stderr, /Install global skills/);
  assert.deepEqual(f.gitCalls(), []);
  assert.deepEqual(f.calls(), []);
});

for (const global of [false, true]) {
  test(`updates each skill only for its existing agents (global: ${global})`, (t) => {
    const f = fixture(t, installed, globalManifest, { globalSkills: {
      ...globalInstalled, beta: { source: REPO, skillFolderHash: "5".repeat(64) },
    } });
    const scope = global ? "global" : "project";
    f.inventory([
      { name: "alpha", source: REPO, scope, path: f.skillPath, agents: ["GitHub Copilot", "Cursor", "Claude Code"] },
      { name: "beta", source: REPO, scope, path: f.skillPath, agents: ["Cursor"] },
      { name: "retired", source: REPO, scope, path: f.skillPath, agents: ["Claude Code"] },
      { name: "alpha", source: REPO, scope: global ? "project" : "global", path: f.skillPath, agents: ["AiderDesk"] },
      { name: "alpha", source: "another/pack", scope, path: f.skillPath, agents: ["Windsurf"] },
    ]);
    for (const [agent, names] of [["github-copilot", ["alpha"]], ["cursor", ["alpha", "beta"]], ["claude-code", ["alpha", "retired"]]]) {
      for (const name of names) {
        const path = join(f.agentRoot, agent, name);
        mkdirSync(path, { recursive: true });
        writeFileSync(join(path, "SKILL.md"), "# Old skill\n");
      }
    }
    const before = readdirSync(f.agentRoot, { recursive: true }).sort();
    const result = f.run("update", ...(global ? ["--global"] : []));
    assert.equal(result.status, 0, result.stderr);
    const flags = global ? ["-g"] : [];
    assert.deepEqual(f.calls(), [
      { args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "alpha", "-y", ...flags, "--agent", "github-copilot", "cursor", "claude-code"], cwd: f.project },
      { args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "beta", "-y", ...flags, "--agent", "cursor"], cwd: f.project },
      { args: ["--yes", SKILLS_PACKAGE, "remove", "--skill", "retired", "-y", ...flags, "--agent", "claude-code"], cwd: f.project },
    ]);
    assert.deepEqual(readdirSync(f.agentRoot, { recursive: true }).sort(), before);
    assert.deepEqual(f.listCalls(), [
      { args: ["--yes", SKILLS_PACKAGE, "list", "--json", ...(global ? ["--global"] : [])], cwd: f.project },
    ]);
  });
}

for (const command of ["status", "update"]) {
  for (const option of [["--agent", "claude-code"], ["--agent=claude-code"], ["-a", "claude-code"], ["--agent"]]) {
    test(`${command} rejects agent selection (${option.join(" ")}) before fetching or installing`, (t) => {
      const f = fixture(t, installed, globalManifest);
      const result = f.run(command, ...option);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /--agent is not supported/);
      assert.deepEqual(f.gitCalls(), []);
      assert.deepEqual(f.listCalls(), []);
      assert.deepEqual(f.calls(), []);
      assert.deepEqual(readdirSync(f.agentRoot), []);
    });
  }
}

test("installed agent display names are converted to explicit CLI identifiers", (t) => {
  const f = fixture(t, installed, globalManifest);
  const names = [
    ["AiderDesk", "aider-desk"], ["Autohand Code CLI", "autohand-code"],
    ["IBM Bob", "bob"], ["Code Studio", "codestudio"], ["Cortex Code", "cortex"],
    ["Deep Agents", "deepagents"], ["Devin for Terminal", "devin"], ["Grok Build", "grok"],
    ["Kilo Code", "kilo"], ["Roo Code", "roo"], ["Rovo Dev", "rovodev"],
    ["inference.sh", "inference-sh"], ["GitHub Copilot", "github-copilot"],
    ["Universal", "universal"],
  ];
  f.inventory([{
    name: "alpha", source: REPO, scope: "global", path: f.skillPath,
    agents: [...names.map(([name]) => name), "GitHub Copilot"],
  }]);
  const result = f.run("update", "--global", "--skill", "alpha");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.calls(), [{
    args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "alpha", "-y", "-g", "--agent", ...names.map(([, id]) => id)],
    cwd: f.project,
  }]);
});

test("changed skills with the same existing agents share one add command", (t) => {
  const f = fixture(t);
  f.inventory([
    { name: "alpha", source: REPO, scope: "project", path: f.skillPath, agents: ["Claude Code", "Cursor"] },
    { name: "beta", source: REPO, scope: "project", path: f.skillPath, agents: ["Cursor", "Claude Code"] },
  ]);
  const result = f.run("update");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.calls(), [{
    args: [
      "--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`,
      "--skill", "alpha", "--skill", "beta", "-y", "--agent", "claude-code", "cursor",
    ],
    cwd: f.project,
  }]);
});

test("dry-run discovers and prints agent targets without changing directories", (t) => {
  const f = fixture(t, installed, globalManifest);
  const result = f.run("update", "--global", "--dry-run");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Update alpha for existing agents: claude-code/);
  assert.match(result.stdout, /Remove retired for existing agents: claude-code/);
  assert.match(result.stdout, /Dry run: no changes made/);
  assert.equal(f.listCalls().length, 1);
  assert.deepEqual(f.calls(), []);
  assert.deepEqual(readdirSync(f.agentRoot), []);
});

test("stale lock entries and missing skill paths never create installations", (t) => {
  const f = fixture(t, installed, globalManifest);
  f.inventory([
    { name: "alpha", source: REPO, scope: "global", path: null, agents: [] },
    { name: "retired", source: REPO, scope: "global", path: join(f.project, "absent"), agents: ["Claude Code"] },
  ]);
  const result = f.run("update", "--global");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No existing agent installations to update/);
  assert.deepEqual(f.calls(), []);
  assert.deepEqual(readdirSync(f.agentRoot), []);
});

test("inventory failures abort before any mutation, without automatic agent fallback", (t) => {
  const f = fixture(t);
  for (const inventory of [
    { error: "discovery failed" }, "not json", {}, [{ name: "alpha", agents: ["*"] }],
    [{ name: "alpha", source: REPO, scope: "project", path: f.skillPath, agents: ["*"] }],
  ]) {
    f.inventory(inventory);
    const result = f.run("update");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /skills list/);
  }
  assert.deepEqual(f.calls(), []);
  assert.deepEqual(readdirSync(f.agentRoot), []);
});

for (const option of ["skill", "to", "lock"]) {
  test(`rejects missing --${option} values before fetching or installing`, (t) => {
    const f = fixture(t);
    for (const suffix of [[], ["--dry-run"]]) {
      const result = f.run("update", `--${option}`, ...suffix);
      assert.equal(result.status, 1);
      assert.match(result.stderr, new RegExp(`--${option} requires a value`));
    }
    assert.deepEqual(f.gitCalls(), []);
    assert.deepEqual(f.calls(), []);
  });
}

test("rejects malformed, duplicate and unknown options", (t) => {
  const f = fixture(t);
  for (const args of [
    ["--skill", "alpha,"],
    ["--skill", " "],
    ["--skill", "alpha", "--skill", "beta"],
    ["--dryrun"],
  ]) {
    const result = f.run("update", ...args);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.notEqual(result.stderr.trim(), "");
  }
  assert.deepEqual(f.gitCalls(), []);
  assert.deepEqual(f.calls(), []);
});

for (const hash of ["other-hash", "new-alpha"]) {
  test(`blocks source collisions even with hash ${hash}`, (t) => {
    const f = fixture(t, {
      ...installed,
      alpha: { source: "another/pack", computedHash: hash },
    });
    const status = f.run("status");
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, /alpha\s+conflict: installed from another\/pack/);
    for (const suffix of [[], ["--dry-run"]]) {
      const update = f.run("update", ...suffix);
      assert.equal(update.status, 1);
      assert.match(update.stderr, /Refusing to overwrite.*alpha/);
    }
    assert.deepEqual(f.calls(), []);
  });
}

test("a selective plan excludes unselected changes, removals and source conflicts", (t) => {
  const f = fixture(t, {
    ...installed,
    beta: { source: "another/pack", computedHash: "other-hash" },
  });
  for (const args of [["status", "--skill", "alpha"], ["update", "--skill", "alpha", "--dry-run"]]) {
    const result = f.run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /alpha\s+lockfile hash old-alph -> new-alph/);
    assert.doesNotMatch(result.stdout, /beta|retired/);
  }
  assert.deepEqual(f.calls(), []);
  const result = f.run("update", "--skill", "alpha");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.calls(), [{
    args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "alpha", "-y", "--agent", "claude-code"],
    cwd: f.project,
  }]);
});

test("unknown selected skills fail without installer calls", (t) => {
  const f = fixture(t);
  const result = f.run("update", "--skill", "missing", "--dry-run");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Not in release v1.2.3: missing/);
  assert.deepEqual(f.calls(), []);
});

test("external lock targets its project for skill adds and removals only", (t) => {
  const f = fixture(t);
  const lockPath = join(f.other, "skills-lock.json");
  writeFileSync(lockPath, JSON.stringify({ version: 2, skills: {
    alpha: installed.alpha,
    beta: { source: REPO, computedHash: "new-beta" },
    externalRetired: { source: REPO, computedHash: "old" },
    unrelated: { source: "another/pack", computedHash: "other" },
  } }));
  const result = f.run("update", "--lock", lockPath);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.calls(), [
    { args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "alpha", "-y", "--agent", "claude-code"], cwd: f.other },
    { args: ["--yes", SKILLS_PACKAGE, "remove", "--skill", "externalRetired", "-y", "--agent", "claude-code"], cwd: f.other },
  ]);
});

test("full update changes installed skills and removes retired skills, without adding missing skills", (t) => {
  const f = fixture(t, {
    alpha: installed.alpha,
    retired: installed.retired,
    unrelated: { source: "another/pack", computedHash: "other" },
  });
  const result = f.run("update", "--to", "1.2.3");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.calls(), [
    { args: ["--yes", SKILLS_PACKAGE, "add", `${REPO}#v1.2.3`, "--skill", "alpha", "-y", "--agent", "claude-code"], cwd: f.project },
    { args: ["--yes", SKILLS_PACKAGE, "remove", "--skill", "retired", "-y", "--agent", "claude-code"], cwd: f.project },
  ]);
});

for (const global of [false, true]) {
  for (const selected of [false, true]) {
    test(`missing target skills report nothing installed (global: ${global}, selected: ${selected})`, (t) => {
      const skills = selected
        ? { beta: { source: REPO, computedHash: "old-beta", skillFolderHash: "3".repeat(64) } }
        : { unrelated: { source: "another/pack", computedHash: "other", skillFolderHash: "4".repeat(64) } };
      const f = fixture(t, skills, globalManifest, { globalSkills: skills });
      const args = [...(global ? ["--global"] : []), ...(selected ? ["--skill", "alpha"] : [])];
      for (const dryRun of [false, true]) {
        const result = f.run("update", ...args, ...(dryRun ? ["--dry-run"] : []));
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /None of the selected skills are recorded in the lockfile; nothing to update\./);
        assert.doesNotMatch(result.stdout, /already at this release/);
        if (dryRun) assert.match(result.stdout, /Dry run: no changes made\./);
      }
      assert.deepEqual(f.calls(), []);
      assert.deepEqual(f.listCalls(), []);
    });
  }

  test(`unchanged installed skills with missing skills retain the up-to-date message (global: ${global})`, (t) => {
    const skills = { beta: { source: REPO, computedHash: "2".repeat(64), skillFolderHash: "2".repeat(64) } };
    const f = fixture(t, skills, globalManifest, { globalSkills: skills });
    const result = f.run("update", ...(global ? ["--global"] : []));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /alpha\s+not recorded in lockfile; skipped/);
    assert.match(result.stdout, /Selected lockfile hashes match this release/);
    assert.doesNotMatch(result.stdout, /None of the selected skills are installed/);
    assert.deepEqual(f.calls(), []);
    assert.deepEqual(f.listCalls(), []);
  });
}

test("matching pack hashes produce no installer calls", (t) => {
  const f = fixture(t, {
    alpha: { source: REPO, computedHash: "new-alpha" },
    beta: { source: REPO, computedHash: "new-beta" },
  });
  const result = f.run("update");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Selected lockfile hashes match this release/);
  assert.match(result.stdout, /shared per-skill lockfile metadata only/);
  assert.match(result.stdout, /Per-agent installations were not verified/);
  assert.doesNotMatch(result.stdout, /already at this release|unchanged/);
  assert.match(result.stdout, /MCP version for this release: @example\/mcp@1\.0\.0/);
  assert.match(result.stdout, /Update your MCP configuration manually for all agents/);
  assert.deepEqual(f.calls(), []);
});

test("removed MCP configuration options fail before fetching or installing", (t) => {
  const f = fixture(t);
  for (const option of ["--mcp", "--skip-mcp", "--mcp-only"]) {
    const result = f.run("update", option);
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`Unknown option: ${option}`));
  }
  assert.deepEqual(f.gitCalls(), []);
  assert.deepEqual(f.calls(), []);
});

for (const args of [["status"], ["update", "--dry-run"], ["update"]]) {
  test(`${args.join(" ")} reports MCP for manual updates without configuring agents`, (t) => {
    const f = fixture(t);
    const configs = [
      join(f.project, ".mcp.json"),
      join(f.project, ".vscode", "mcp.json"),
    ];
    mkdirSync(dirname(configs[1]));
    const content = '{"mcpServers":{"existing":{"command":"keep-me"}}}\n';
    for (const path of configs) writeFileSync(path, content);
    const result = f.run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /MCP version for this release: @example\/mcp@1\.0\.0/);
    assert.match(result.stdout, /Update your MCP configuration manually for all agents/);
    assert.match(result.stdout, /This script never changes MCP configuration/);
    for (const path of configs) assert.equal(readFileSync(path, "utf8"), content);
    const calls = f.calls();
    assert.equal(calls.length, args.length === 1 && args[0] === "update" ? 2 : 0);
    for (const call of calls) assert.equal(call.args[1], SKILLS_PACKAGE);
  });
}

test("releases without MCP metadata still update skills normally", (t) => {
  const f = fixture(t, installed, { ...manifest, mcp: null });
  const result = f.run("update");
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /MCP/);
  assert.equal(f.calls().length, 2);
  for (const call of f.calls()) assert.equal(call.args[1], SKILLS_PACKAGE);
});
