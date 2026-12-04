import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, symlinkSync, rmSync, realpathSync, existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { McpConfig } from "../config.js";
import { makeEdgeworkersTools } from "../tools/edgeworkers/index.js";

const { MockEdgeGrid, mockAuth, mockSend } = vi.hoisted(() => ({
  MockEdgeGrid: vi.fn(),
  mockAuth: vi.fn(),
  mockSend: vi.fn(),
}));
vi.mock("akamai-edgegrid", () => ({ default: MockEdgeGrid }));

let base: string; // canonical temp dir holding everything
let approved: string;
let outside: string;

function cfg(over: Partial<McpConfig>): McpConfig {
  return {
    edgerc: "/fake/.edgerc",
    section: "default",
    tools: { edgeworkers: ["*"], edgekv: ["*"] },
    uploadRoots: [],
    downloadRoots: [],
    ...over,
  };
}

function tool(config: McpConfig, name: string) {
  return makeEdgeworkersTools(config).find((t) => t.name === name)!;
}

function text(r: { content: Array<{ type: string; text?: string }> }): string {
  return r.content[0]?.text ?? "";
}

beforeEach(() => {
  vi.clearAllMocks();
  // eslint-disable-next-line prefer-arrow-callback -- constructor mock requires function keyword
  MockEdgeGrid.mockImplementation(function ctor() {
    return { auth: mockAuth };
  });
  mockAuth.mockReturnValue({ send: mockSend });
  mockSend.mockImplementation((cb: (e: null, res: { data: ArrayBuffer }, body: string) => void) => {
    cb(null, { data: new TextEncoder().encode("downloaded").buffer as ArrayBuffer }, "{}");
  });
  base = realpathSync(mkdtempSync(join(tmpdir(), "pp-")));
  approved = join(base, "approved");
  outside = join(base, "outside");
  mkdirSync(approved);
  mkdirSync(outside);
  writeFileSync(join(approved, "b.tgz"), "bundle");
  writeFileSync(join(outside, "secret.tgz"), "secret");
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe.each([
  ["createVersion", { edgeWorkerId: 1 }],
  ["validateCodeBundle", {}],
])("%s upload policy", (name, extra) => {
  const run = (config: McpConfig, bundlePath: string) => tool(config, name).handler({ ...extra, bundlePath });

  it("accepts a file inside an approved folder (and multiple roots)", async () => {
    mockSend.mockImplementation((cb: (e: null, r: undefined, b: string) => void) => cb(null, undefined, "{}"));
    const r = await run(cfg({ uploadRoots: [outside, approved] }), join(approved, "b.tgz"));
    expect(r.isError).toBeUndefined();
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["missing configuration", () => cfg({}), () => join(approved, "b.tgz"), /no upload folder is configured/],
    ["file outside roots", () => cfg({ uploadRoots: [approved] }), () => join(outside, "secret.tgz"), /outside the approved upload/],
    ["traversal", () => cfg({ uploadRoots: [approved] }), () => `${approved}/../outside/secret.tgz`, /outside the approved upload/],
    ["similarly named folder", () => cfg({ uploadRoots: [approved] }), () => `${approved}-evil/b.tgz`, /./],
    ["relative path", () => cfg({ uploadRoots: [approved] }), () => "b.tgz", /absolute/],
    ["directory", () => cfg({ uploadRoots: [base] }), () => approved, /regular file/],
    ["non-existent root", () => cfg({ uploadRoots: [join(base, "nope")] }), () => join(approved, "b.tgz"), /existing absolute directory/],
  ])("rejects %s without contacting Akamai", async (_n, mk, path, msg) => {
    mkdirSync(`${approved}-evil`, { recursive: true });
    writeFileSync(`${approved}-evil/b.tgz`, "x");
    const r = await run(mk(), path());
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(msg);
    expect(MockEdgeGrid).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("rejects a symlinked file that escapes the approved folder", async () => {
    symlinkSync(join(outside, "secret.tgz"), join(approved, "link.tgz"));
    const r = await run(cfg({ uploadRoots: [approved] }), join(approved, "link.tgz"));
    expect(r.isError).toBe(true);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("rejects a path through a symlinked directory that escapes", async () => {
    symlinkSync(outside, join(approved, "dir"));
    const r = await run(cfg({ uploadRoots: [approved] }), join(approved, "dir", "secret.tgz"));
    expect(r.isError).toBe(true);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("allows a symlink that stays inside the approved folder", async () => {
    mockSend.mockImplementation((cb: (e: null, r: undefined, b: string) => void) => cb(null, undefined, "{}"));
    symlinkSync(join(approved, "b.tgz"), join(approved, "ok.tgz"));
    const r = await run(cfg({ uploadRoots: [approved] }), join(approved, "ok.tgz"));
    expect(r.isError).toBeUndefined();
  });
});

describe.each([
  ["downloadVersionContent", { edgeWorkerId: 1, version: "1" }],
  ["downloadRevisionContent", { edgeWorkerId: 1, revisionId: "1-1" }],
])("%s download policy", (name, extra) => {
  const run = (config: McpConfig, outputPath: string) => tool(config, name).handler({ ...extra, outputPath });

  it("creates a new file inside an approved folder", async () => {
    const out = join(approved, "new.tgz");
    const r = await run(cfg({ downloadRoots: [approved] }), out);
    expect(r.isError).toBeUndefined();
    expect(readFileSync(out, "utf-8")).toBe("downloaded");
  });

  it.each([
    ["missing configuration", () => cfg({}), () => join(approved, "n.tgz"), /no download folder is configured/],
    ["outside roots", () => cfg({ downloadRoots: [approved] }), () => join(outside, "n.tgz"), /outside the approved download/],
    ["traversal", () => cfg({ downloadRoots: [approved] }), () => `${approved}/../outside/n.tgz`, /outside the approved download/],
    ["similarly named folder", () => cfg({ downloadRoots: [approved] }), () => `${approved}-evil/n.tgz`, /./],
    ["relative path", () => cfg({ downloadRoots: [approved] }), () => "n.tgz", /absolute/],
    ["missing parent folder", () => cfg({ downloadRoots: [approved] }), () => join(approved, "sub", "n.tgz"), /does not exist/],
  ])("rejects %s without contacting Akamai", async (_n, mk, path, msg) => {
    mkdirSync(`${approved}-evil`, { recursive: true });
    const r = await run(mk(), path());
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(msg);
    expect(MockEdgeGrid).not.toHaveBeenCalled();
    expect(readdirSync(outside)).toEqual(["secret.tgz"]);
    expect(readdirSync(`${approved}-evil`)).toEqual([]);
  });

  it("rejects a symlinked directory that escapes the approved folder", async () => {
    symlinkSync(outside, join(approved, "dir"));
    const r = await run(cfg({ downloadRoots: [approved] }), join(approved, "dir", "n.tgz"));
    expect(r.isError).toBe(true);
    expect(existsSync(join(outside, "n.tgz"))).toBe(false);
  });

  it("never overwrites an existing file", async () => {
    const out = join(approved, "b.tgz");
    const r = await run(cfg({ downloadRoots: [approved] }), out);
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/Refusing to overwrite/);
    expect(readFileSync(out, "utf-8")).toBe("bundle");
    expect(MockEdgeGrid).not.toHaveBeenCalled();
  });

  it("does not write through a symlink at the destination (even dangling)", async () => {
    symlinkSync(join(outside, "target.tgz"), join(approved, "dangling.tgz"));
    const r = await run(cfg({ downloadRoots: [approved] }), join(approved, "dangling.tgz"));
    expect(r.isError).toBe(true);
    expect(existsSync(join(outside, "target.tgz"))).toBe(false);
  });

  it("leaves an existing file untouched if the name is taken after the pre-check", async () => {
    const out = join(approved, "race.tgz");
    // File appears while the request is in flight.
    mockSend.mockImplementation((cb: (e: null, r: { data: ArrayBuffer }, b: string) => void) => {
      writeFileSync(out, "winner");
      cb(null, { data: new TextEncoder().encode("downloaded").buffer as ArrayBuffer }, "{}");
    });
    const r = await run(cfg({ downloadRoots: [approved] }), out);
    expect(r.isError).toBe(true);
    expect(readFileSync(out, "utf-8")).toBe("winner");
  });

  it("leaves no file behind when the download fails", async () => {
    mockSend.mockImplementation((cb: (e: { message: string }) => void) => cb({ message: "boom" }));
    const out = join(approved, "fail.tgz");
    const r = await run(cfg({ downloadRoots: [approved] }), out);
    expect(r.isError).toBe(true);
    expect(existsSync(out)).toBe(false);
  });

  it("leaves no file behind when the response body is empty", async () => {
    mockSend.mockImplementation((cb: (e: null, r: undefined, b: string) => void) => cb(null, undefined, ""));
    const out = join(approved, "empty.tgz");
    const r = await run(cfg({ downloadRoots: [approved] }), out);
    expect(r.isError).toBe(true);
    expect(existsSync(out)).toBe(false);
  });
});

describe("upload and download roots are independent", () => {
  it("download roots do not authorize uploads and vice versa", async () => {
    const up = await tool(cfg({ downloadRoots: [approved] }), "validateCodeBundle").handler({ bundlePath: join(approved, "b.tgz") });
    expect(up.isError).toBe(true);
    const down = await tool(cfg({ uploadRoots: [approved] }), "downloadVersionContent").handler({
      edgeWorkerId: 1, version: "1", outputPath: join(approved, "n.tgz"),
    });
    expect(down.isError).toBe(true);
  });

  it("non-bundle tools keep working with no folders configured", async () => {
    mockSend.mockImplementation((cb: (e: null, r: undefined, b: string) => void) => cb(null, undefined, '{"ok":true}'));
    const r = await tool(cfg({}), "listLimits").handler({});
    expect(r.isError).toBeUndefined();
  });
});
