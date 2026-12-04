import { constants } from "node:fs";
import { lstat, open, realpath, stat, unlink } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import type { McpConfig } from "../config.js";

/**
 * Folder policy for bundle uploads (reads) and downloads (writes).
 *
 * Approved folders come only from the config file loaded at startup (`uploadRoots`,
 * `downloadRoots`); no tool argument can add or change them.
 *
 * Known limitation: Node has no openat()/RESOLVE_BENEATH, so a path cannot be resolved and
 * opened atomically. We resolve symlinks, open without following a final symlink, then re-verify
 * that the opened file is the one at the approved location. This narrows, but cannot fully close,
 * the window in which a local attacker with write access to an approved folder (or its parents)
 * swaps a directory for a symlink. Hard links inside an approved folder are indistinguishable
 * from regular files. Approved folders should be owned by the user alone.
 */

const CONFIG_HINT = "~/.config/edge-skills/mcp.config.json (or the file named by MCP_CONFIG_PATH / --config)";

export class PathPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathPolicyError";
  }
}

type Operation = "upload" | "download";

function key(op: Operation): "uploadRoots" | "downloadRoots" {
  return op === "upload" ? "uploadRoots" : "downloadRoots";
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Resolve configured roots to canonical existing directories; unusable entries are skipped. */
async function resolveRoots(config: McpConfig, op: Operation): Promise<string[]> {
  const configured = config[key(op)];
  if (configured.length === 0) {
    throw new PathPolicyError(
      `Bundle ${op}s are disabled because no ${op} folder is configured. ` +
        `Ask the user to add "${key(op)}": ["/absolute/path/to/folder"] to ${CONFIG_HINT} ` +
        `and restart the MCP server. This cannot be changed from a tool call.`,
    );
  }
  const resolved: string[] = [];
  for (const root of configured) {
    if (!isAbsolute(root)) continue;
    try {
      const real = await realpath(root);
      if ((await stat(real)).isDirectory()) resolved.push(real);
    } catch {
      // Missing or unreadable folder: skip it.
    }
  }
  if (resolved.length === 0) {
    throw new PathPolicyError(
      `Bundle ${op}s are disabled because none of the configured ${key(op)} ` +
        `(${configured.join(", ")}) is an existing absolute directory. ` +
        `Ask the user to fix ${CONFIG_HINT} and restart the MCP server.`,
    );
  }
  return resolved;
}

function requireAbsolute(path: string): void {
  if (path === "" || path.includes("\0")) throw new PathPolicyError("Path is empty or invalid.");
  if (!isAbsolute(path)) throw new PathPolicyError(`Path must be absolute: ${path}`);
}

function outside(op: Operation, path: string, roots: string[]): PathPolicyError {
  return new PathPolicyError(
    `Path is outside the approved ${op} folders: ${path}. Approved: ${roots.join(", ")}. ` +
      `Ask the user to add the folder to "${key(op)}" in ${CONFIG_HINT} and restart the MCP server.`,
  );
}

function sameFile(a: { dev: number | bigint; ino: number | bigint }, b: { dev: number | bigint; ino: number | bigint }): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

/** Resolve and validate an upload source without opening it. Returns the canonical path. */
async function resolveUploadPath(config: McpConfig, path: string): Promise<string> {
  requireAbsolute(path);
  const roots = await resolveRoots(config, "upload");
  let real: string;
  try {
    real = await realpath(path);
  } catch {
    throw new PathPolicyError(`Bundle file not found or not accessible: ${path}`);
  }
  if (!roots.some((r) => isInside(r, real))) throw outside("upload", path, roots);
  if (!(await stat(real)).isFile()) throw new PathPolicyError(`Bundle path is not a regular file: ${path}`);
  return real;
}

/**
 * Read a bundle for upload, enforcing `uploadRoots`. Throws PathPolicyError before any network
 * request can be made if the path is not allowed.
 */
export async function readApprovedUpload(config: McpConfig, path: string): Promise<Buffer> {
  const real = await resolveUploadPath(config, path);
  let handle: FileHandle;
  try {
    // O_NOFOLLOW: refuse if the final component was swapped for a symlink after resolution.
    // O_NONBLOCK: never hang if it was swapped for a FIFO.
    handle = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    throw new PathPolicyError(`Bundle file changed or is not accessible: ${path}`);
  }
  try {
    const opened = await handle.stat();
    // Re-verify after open: the path must still resolve to itself and to the file we hold.
    const [again, now] = await Promise.all([realpath(real), stat(real)]);
    if (!opened.isFile() || again !== real || !sameFile(opened, now)) {
      throw new PathPolicyError(`Bundle file changed while being opened: ${path}`);
    }
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

/** Resolve a download destination's canonical parent. Never creates directories. */
async function resolveDownloadTarget(
  config: McpConfig,
  path: string,
): Promise<{ target: string; roots: string[] }> {
  requireAbsolute(path);
  const roots = await resolveRoots(config, "download");
  const name = basename(path);
  if (name === "" || name === "." || name === ".." || path.endsWith(sep)) {
    throw new PathPolicyError(`Download path must name a file, not a directory: ${path}`);
  }
  let parent: string;
  try {
    parent = await realpath(dirname(path));
    if (!(await stat(parent)).isDirectory()) throw new Error("not a directory");
  } catch {
    throw new PathPolicyError(`Destination folder does not exist: ${dirname(path)}`);
  }
  const target = join(parent, name);
  if (!roots.some((r) => isInside(r, parent))) throw outside("download", path, roots);
  return { target, roots };
}

function nameTaken(path: string): PathPolicyError {
  return new PathPolicyError(
    `Refusing to overwrite existing file: ${path}. Choose a different outputPath or ask the user to remove the file.`,
  );
}

/**
 * Validate a download destination before any network request. Rejects paths outside
 * `downloadRoots` and names that are already taken (including dangling symlinks).
 */
export async function assertApprovedDownload(config: McpConfig, path: string): Promise<void> {
  const { target } = await resolveDownloadTarget(config, path);
  try {
    await lstat(target);
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return; // cast safe: fs errors carry code
    throw err;
  }
  throw nameTaken(path);
}

/**
 * Write downloaded bytes to a new file inside `downloadRoots`. The file is created exclusively
 * (O_CREAT|O_EXCL, which never follows a symlink and never truncates), and removed again if the
 * write fails, so no partial file is left behind. Returns the canonical path written.
 */
export async function writeApprovedDownload(config: McpConfig, path: string, data: Uint8Array): Promise<string> {
  const { target, roots } = await resolveDownloadTarget(config, path);
  let handle: FileHandle;
  try {
    handle = await open(target, "wx");
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") throw nameTaken(path); // cast safe: fs errors carry code
    throw err;
  }
  let created = true;
  try {
    // Re-verify after creation that the new file really lives in an approved folder.
    const mine = await handle.stat();
    const [parentNow, atPath] = await Promise.all([realpath(dirname(target)), lstat(target)]);
    if (!roots.some((r) => isInside(r, parentNow)) || !sameFile(mine, atPath)) {
      // Cannot safely unlink: the path may now point somewhere we do not control.
      created = false;
      throw new PathPolicyError(`Destination changed while writing; download aborted: ${path}`);
    }
    await handle.writeFile(data);
    await handle.sync();
    return target;
  } catch (err: unknown) {
    if (created) {
      // Remove only the file we created (identity-checked) so no partial file remains.
      try {
        const [mine, atPath] = await Promise.all([handle.stat(), lstat(target)]);
        if (sameFile(mine, atPath)) await unlink(target);
      } catch {
        // Best effort.
      }
    }
    throw err;
  } finally {
    await handle.close();
  }
}
