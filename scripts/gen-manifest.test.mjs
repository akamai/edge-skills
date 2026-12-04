import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GENERATOR = join(ROOT, "scripts", "gen-manifest.mjs");

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "manifest-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const scriptsDir = join(dir, "scripts");
  const mcpDir = join(dir, "mcp");
  const skillDir = join(dir, "skills", "fixture-skill");
  const referencesDir = join(skillDir, "references");
  const ignoredDirs = [".git", "__pycache__", "__pypackages__", "metadata.json"]
    .map((name) => join(skillDir, name));
  mkdirSync(scriptsDir, { recursive: true });
  mkdirSync(mcpDir);
  mkdirSync(referencesDir, { recursive: true });
  for (const path of ignoredDirs) mkdirSync(path, { recursive: true });
  copyFileSync(GENERATOR, join(scriptsDir, "gen-manifest.mjs"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1.2.3" }));
  writeFileSync(join(skillDir, "SKILL.md"), "# Fixture skill\n");
  writeFileSync(join(referencesDir, "guide.md"), "Fixture reference\n");
  for (const path of ignoredDirs) writeFileSync(join(path, "ignored.txt"), "ignored content");
  writeFileSync(join(referencesDir, "metadata.json"), '{"ignored":true}');
  writeFileSync(join(dir, "mcp", "package.json"), JSON.stringify({
    name: "@example/fixture-mcp",
    version: "2.3.4",
  }));
  return {
    dir,
    skillDir,
    manifestPath: join(dir, "pack-manifest.json"),
    hash: () => {
      const result = spawnSync(process.execPath, [join(scriptsDir, "gen-manifest.mjs"), "--version", "1.2.3"], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(readFileSync(join(dir, "pack-manifest.json"), "utf8")).skills["fixture-skill"].hash;
    },
    run: (...args) => spawnSync(process.execPath, [join(scriptsDir, "gen-manifest.mjs"), ...args], {
      cwd: dir,
      encoding: "utf8",
    }),
  };
}

test("manifest generation matches skills@1.9.0 and excludes installer metadata and caches", (t) => {
  const f = fixture(t);
  const generated = f.run("--version", "1.2.3");
  assert.equal(generated.status, 0, generated.stderr);

  const manifest = JSON.parse(readFileSync(f.manifestPath, "utf8"));
  assert.equal(manifest.pack, "1.2.3");
  assert.deepEqual(manifest.skills, {
    "fixture-skill": { hash: "f8baf170e9bef9b5f009941bba69d64bc96862ef8050ff72929def4c5188d9be" },
  });
  assert.deepEqual(manifest.mcp, { package: "@example/fixture-mcp", version: "2.3.4" });
});

test("portable hashing uses UTF-8 byte ordering, not localeCompare", (t) => {
  const f = fixture(t);
  for (const name of ["a.md", "Z.md", "_note.md", "B.md"]) {
    writeFileSync(join(f.skillDir, name), `${name}\n`);
  }
  assert.equal(f.hash(), "01177b8d09aefd9083179ca41418816041067297fbf8ff3979660ba504307b22");
});

test("portable hashing frames paths and content to avoid legacy concatenation collisions", (t) => {
  const f = fixture(t);
  writeFileSync(join(f.skillDir, "a"), "bc");
  const first = f.hash();
  assert.equal(first, "1c0379f52783b7451e2e11dbc1373bc7d5b802fa5ad6f9567b4d1b15811a8e54");
  rmSync(join(f.skillDir, "a"));
  writeFileSync(join(f.skillDir, "ab"), "c");
  assert.notEqual(f.hash(), first);
});

test("portable hashing normalizes text CRLF but preserves binary and lone CR bytes", (t) => {
  const f = fixture(t);
  const path = join(f.skillDir, "text.txt");
  writeFileSync(path, Buffer.from([0xe9, 0x0d, 0x0a, 0x0d]));
  const normalized = f.hash();
  writeFileSync(path, Buffer.from([0xe9, 0x0a, 0x0d]));
  assert.equal(f.hash(), normalized);
  writeFileSync(path, Buffer.from([0xe9, 0x0a, 0x0a]));
  assert.notEqual(f.hash(), normalized);

  writeFileSync(path, Buffer.from([0, 0x0d, 0x0a]));
  const binary = f.hash();
  writeFileSync(path, Buffer.from([0, 0x0a]));
  assert.notEqual(f.hash(), binary);
});

test("portable hashing includes node_modules and dotfiles", (t) => {
  const f = fixture(t);
  const original = f.hash();
  const dependencies = join(f.skillDir, "node_modules");
  mkdirSync(dependencies);
  writeFileSync(join(dependencies, "data.txt"), "dependency\n");
  const withDependency = f.hash();
  assert.notEqual(withDependency, original);
  writeFileSync(join(f.skillDir, ".config"), "config\n");
  assert.notEqual(f.hash(), withDependency);
});

test("portable hashing follows in-folder links and skips broken, cyclic, and external links", (t) => {
  const f = fixture(t);
  symlinkSync("references/guide.md", join(f.skillDir, "guide-link.md"));
  symlinkSync("references", join(f.skillDir, "reference-link"), "dir");
  symlinkSync(".", join(f.skillDir, "cycle"), "dir");
  symlinkSync("missing.md", join(f.skillDir, "broken"));
  symlinkSync("loop", join(f.skillDir, "loop"));
  const outside = `${f.skillDir}-outside`;
  mkdirSync(outside);
  writeFileSync(join(outside, "secret.txt"), "outside\n");
  symlinkSync(outside, join(f.skillDir, "external"), "dir");
  symlinkSync(join(outside, "secret.txt"), join(f.skillDir, "external-file"));
  assert.equal(f.hash(), "a5f4ff33e124cffedb2ba4e7d2a0ea732976bc0939391c71c02ecd497df3f27c");
});

test("workflow hashing example stays aligned with the generator", (t) => {
  const f = fixture(t);
  const workflow = readFileSync(join(ROOT, "skills/akamai-edge-skills-manager/references/release-workflow.md"), "utf8");
  const script = workflow.match(/<<'NODE'\n([\s\S]*?)\nNODE/);
  assert.ok(script, "workflow must include the runnable hashing procedure");
  writeFileSync(join(f.skillDir, "SKILL.md"), "# Fixture skill\r\n");
  writeFileSync(join(f.skillDir, "Z.md"), "Ordering\n");
  symlinkSync("references", join(f.skillDir, "linked"), "dir");
  const result = spawnSync(process.execPath, ["--input-type=module", "-", f.skillDir], {
    input: script[1],
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), f.hash());
});

test("--check uses the package version and detects a stale manifest label", (t) => {
  const f = fixture(t);
  const generated = f.run("--version", "1.2.3");
  assert.equal(generated.status, 0, generated.stderr);

  const current = f.run("--check");
  assert.equal(current.status, 0, current.stderr);
  assert.match(current.stdout, /up to date \(pack 1\.2\.3\)/);

  const manifest = JSON.parse(readFileSync(f.manifestPath, "utf8"));
  manifest.pack = "1.2.2";
  writeFileSync(f.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const stale = f.run("--check");
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /pack-manifest\.json is out of date/);
});

test("--check rejects --version even when it matches the manifest label", (t) => {
  const f = fixture(t);
  const generated = f.run("--version", "1.2.2");
  assert.equal(generated.status, 0, generated.stderr);
  const before = readFileSync(f.manifestPath, "utf8");

  for (const version of ["1.2.2", "1.2.3"]) {
    for (const args of [
      ["--check", "--version", version],
      ["--version", version, "--check"],
    ]) {
      const result = f.run(...args);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /--version cannot be combined with --check/);
      assert.match(result.stderr, /root package\.json version/);
      assert.equal(result.stdout, "");
      assert.equal(readFileSync(f.manifestPath, "utf8"), before);
    }
  }
});

test("--check detects skill content changed after manifest generation", (t) => {
  const f = fixture(t);
  const generated = f.run("--version", "1.2.3");
  assert.equal(generated.status, 0, generated.stderr);
  const current = f.run("--check");
  assert.equal(current.status, 0, current.stderr);

  writeFileSync(join(f.dir, "skills", "fixture-skill", "references", "guide.md"), "Updated reference\n");
  const stale = f.run("--check");
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /pack-manifest\.json is out of date/);
});

test("--check detects MCP version changed after manifest generation", (t) => {
  const f = fixture(t);
  const generated = f.run("--version", "1.2.3");
  assert.equal(generated.status, 0, generated.stderr);
  const current = f.run("--check");
  assert.equal(current.status, 0, current.stderr);

  const packagePath = join(f.dir, "mcp", "package.json");
  const pkg = JSON.parse(readFileSync(packagePath, "utf8"));
  pkg.version = "2.3.5";
  writeFileSync(packagePath, JSON.stringify(pkg));
  const stale = f.run("--check");
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /pack-manifest\.json is out of date/);
});
