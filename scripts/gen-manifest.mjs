#!/usr/bin/env node
// Maintainer tool: writes or verifies pack-manifest.json (skill hashes + MCP version) for a release.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_PATH = join(ROOT, "pack-manifest.json");

// Match skills@1.9.0 src/skill-hash.ts (skills-lock.json v2).
function isExcluded(name, isDirectory) {
  return name === "metadata.json" ||
    (isDirectory && [".git", "__pycache__", "__pypackages__"].includes(name));
}

async function collectFiles(currentDir, prefix, root, ancestors, results) {
  const realDir = await realpath(currentDir);
  if (ancestors.has(realDir)) return;
  const branch = new Set(ancestors).add(realDir);
  for (const entry of await readdir(currentDir, { withFileTypes: true })) {
    if (isExcluded(entry.name, entry.isDirectory())) continue;
    const fullPath = join(currentDir, entry.name);
    const path = prefix + entry.name;
    let isDirectory = entry.isDirectory();
    if (entry.isSymbolicLink()) {
      let target;
      try {
        target = await realpath(fullPath);
      } catch (err) {
        if (["ENOENT", "ENOTDIR", "ELOOP"].includes(err.code)) continue;
        throw err;
      }
      if (target !== root && !target.startsWith(root + sep)) continue;
      isDirectory = (await stat(target)).isDirectory();
      if (isExcluded(entry.name, isDirectory)) continue;
    } else if (!isDirectory && !entry.isFile()) {
      continue;
    }
    if (isDirectory) {
      await collectFiles(fullPath, `${path}/`, root, branch, results);
    } else {
      const content = await readFile(fullPath);
      results.push({
        path: Buffer.from(path.split("\\").join("/"), "utf8"),
        content: content.includes(0)
          ? content
          : Buffer.from(content.toString("latin1").replaceAll("\r\n", "\n"), "latin1"),
      });
    }
  }
}

async function hashSkillDir(dir) {
  const files = [];
  await collectFiles(dir, "", await realpath(dir), new Set(), files);
  files.sort((a, b) => Buffer.compare(a.path, b.path));
  const hash = createHash("sha256");
  for (const f of files) {
    hash.update(f.path);
    hash.update("\0");
    hash.update(String(f.content.length));
    hash.update("\0");
    hash.update(f.content);
  }
  return hash.digest("hex");
}

async function buildManifest(version) {
  const skillsDir = join(ROOT, "skills");
  const names = (await readdir(skillsDir, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && existsSync(join(skillsDir, e.name, "SKILL.md")))
    .map((e) => e.name)
    .sort();
  const skills = {};
  for (const name of names) skills[name] = { hash: await hashSkillDir(join(skillsDir, name)) };
  const mcpPkg = join(ROOT, "mcp", "package.json");
  let mcp = null;
  if (existsSync(mcpPkg)) {
    const { name, version: v } = JSON.parse(readFileSync(mcpPkg, "utf8"));
    mcp = { package: name, version: v };
  }
  return { pack: version, skills, mcp };
}

const argv = process.argv.slice(2);
const check = argv.includes("--check");
const vIdx = argv.indexOf("--version");
if (check && vIdx >= 0) {
  console.error("--version cannot be combined with --check; check mode uses the root package.json version.");
  process.exit(1);
}
const existing = existsSync(MANIFEST_PATH) ? readFileSync(MANIFEST_PATH, "utf8") : null;
const packageVersion = check
  ? JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version
  : null;
const version = vIdx >= 0
  ? argv[vIdx + 1]?.trim().replace(/^v/, "")
  : check
    ? packageVersion
    : existing && JSON.parse(existing).pack;
if (!version) {
  console.error("Usage: node scripts/gen-manifest.mjs --version <x.y.z> [--check]");
  process.exit(1);
}
const next = JSON.stringify(await buildManifest(version), null, 2) + "\n";
if (check) {
  if (existing !== next) {
    console.error(`pack-manifest.json is out of date. Run: node scripts/gen-manifest.mjs --version ${version}`);
    process.exit(1);
  }
  console.log(`pack-manifest.json is up to date (pack ${version}).`);
} else {
  writeFileSync(MANIFEST_PATH, next);
  console.log(`Wrote pack-manifest.json (pack ${version}).`);
}
