import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GENERATOR = join(ROOT, "scripts", "gen-plugin.mjs");

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "plugin-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "scripts"));
  copyFileSync(GENERATOR, join(dir, "scripts", "gen-plugin.mjs"));
  writeFileSync(join(dir, "LICENSE"), "Fixture license\n");
  for (const name of ["akamai-edge-routing", "akamai-edge-skills-manager", "unlisted-skill"]) {
    mkdirSync(join(dir, "skills", name, "references"), { recursive: true });
    writeFileSync(join(dir, "skills", name, "SKILL.md"), `# ${name}\n`);
    writeFileSync(join(dir, "skills", name, "references", "guide.md"), "Guide\n");
  }
  writeFileSync(join(dir, "skills", "akamai-edge-routing", ".DS_Store"), "junk");
  writeFileSync(join(dir, "pack-manifest.json"), JSON.stringify({
    pack: "1.2.3",
    skills: { "akamai-edge-routing": { hash: "x" }, "akamai-edge-skills-manager": { hash: "y" } },
  }));
  const pluginDir = join(dir, "plugins", "edge-skills");
  return {
    dir,
    pluginDir,
    run: (...args) => spawnSync(process.execPath, [join(dir, "scripts", "gen-plugin.mjs"), ...args], {
      cwd: dir,
      encoding: "utf8",
    }),
  };
}

test("generation versions from the pack manifest and ships only released, non-excluded skills", (t) => {
  const f = fixture(t);
  const res = f.run();
  assert.equal(res.status, 0, res.stderr);

  const manifest = JSON.parse(readFileSync(join(f.pluginDir, ".claude-plugin", "plugin.json"), "utf8"));
  assert.equal(manifest.version, "1.2.3");
  assert.ok(existsSync(join(f.pluginDir, "skills", "akamai-edge-routing", "references", "guide.md")));
  assert.ok(existsSync(join(f.pluginDir, "LICENSE")));
  assert.equal(existsSync(join(f.pluginDir, "skills", "akamai-edge-skills-manager")), false);
  assert.equal(existsSync(join(f.pluginDir, "skills", "unlisted-skill")), false);
  assert.equal(existsSync(join(f.pluginDir, "skills", "akamai-edge-routing", ".DS_Store")), false);
});

test("--check detects edited, missing, and stray files and a stale version", (t) => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  assert.equal(f.run("--check").status, 0);

  const skillFile = join(f.pluginDir, "skills", "akamai-edge-routing", "SKILL.md");
  writeFileSync(skillFile, "edited\n");
  writeFileSync(join(f.pluginDir, "stray.md"), "stray\n");
  rmSync(join(f.pluginDir, "LICENSE"));
  const stale = f.run("--check");
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /changed plugins\/edge-skills\/skills\/akamai-edge-routing\/SKILL\.md/);
  assert.match(stale.stderr, /unexpected plugins\/edge-skills\/stray\.md/);
  assert.match(stale.stderr, /missing plugins\/edge-skills\/LICENSE/);

  assert.equal(f.run().status, 0);
  const manifestPath = join(dirname(dirname(f.pluginDir)), "pack-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, pack: "1.2.4" }));
  assert.match(f.run("--check").stderr, /changed plugins\/edge-skills\/\.claude-plugin\/plugin\.json/);
});

test("generation registers the manifest's MCP version and --check detects a stale one", (t) => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  assert.equal(existsSync(join(f.pluginDir, ".mcp.json")), false);

  const manifestPath = join(f.dir, "pack-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, mcp: { package: "akamai-edge-skills-mcp", version: "2.0.0" } }));
  assert.match(f.run("--check").stderr, /missing plugins\/edge-skills\/\.mcp\.json/);
  assert.equal(f.run().status, 0);
  const mcp = JSON.parse(readFileSync(join(f.pluginDir, ".mcp.json"), "utf8"));
  assert.deepEqual(mcp, {
    mcpServers: { "akamai-edge-skills-mcp": { command: "npx", args: ["-y", "akamai-edge-skills-mcp@2.0.0"] } },
  });

  writeFileSync(manifestPath, JSON.stringify({ ...manifest, mcp: { package: "akamai-edge-skills-mcp", version: "2.0.1" } }));
  assert.match(f.run("--check").stderr, /changed plugins\/edge-skills\/\.mcp\.json/);
});

test("generation writes the marketplace and --check detects drift in it", (t) => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  const marketplacePath = join(f.dir, ".claude-plugin", "marketplace.json");
  const marketplace = JSON.parse(readFileSync(marketplacePath, "utf8"));
  const plugin = JSON.parse(readFileSync(join(f.pluginDir, ".claude-plugin", "plugin.json"), "utf8"));
  assert.deepEqual(marketplace.plugins, [
    { name: plugin.name, source: "./plugins/edge-skills", description: plugin.description },
  ]);

  writeFileSync(marketplacePath, JSON.stringify({ ...marketplace, plugins: [{ ...marketplace.plugins[0], description: "Stale" }] }));
  assert.match(f.run("--check").stderr, /changed \.claude-plugin\/marketplace\.json/);
  rmSync(marketplacePath);
  assert.match(f.run("--check").stderr, /missing \.claude-plugin\/marketplace\.json/);
});

test("unknown options are rejected before writing", (t) => {
  const f = fixture(t);
  const res = f.run("--version", "9.9.9");
  assert.equal(res.status, 1);
  assert.match(res.stderr, /Unknown option: --version/);
  assert.equal(existsSync(f.pluginDir), false);
});
