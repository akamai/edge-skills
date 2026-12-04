import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { homedir } from "node:os";
import { join } from "node:path";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

// loadConfig reads process.env at call time — import after env setup
let loadConfig: (args?: string[]) => import("../config.js").McpConfig;

beforeEach(async () => {
  vi.resetModules();
  ({ loadConfig } = await import("../config.js"));
});

afterEach(() => {
  delete process.env["MCP_CONFIG_PATH"];
  delete process.env["MCP_EDGERC_PATH"];
  delete process.env["MCP_EDGERC_SECTION"];
  delete process.env["MCP_ACCOUNT_SWITCH_KEY"];
});

describe("loadConfig", () => {
  it("returns full defaults when no config file or env vars exist", () => {
    process.env["MCP_CONFIG_PATH"] = "/nonexistent/path/mcp.config.json";
    const config = loadConfig([]);
    expect(config.edgerc).toBe(join(homedir(), ".edgerc"));
    expect(config.section).toBe("default");
    expect(config.tools).toEqual({ edgeworkers: ["*"], edgekv: ["*"] });
  });

  it("ignores legacy functions and mcs tool settings", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({
      tools: { edgeworkers: ["get*"], edgekv: [], functions: [], mcs: [] },
    }));

    process.env["MCP_CONFIG_PATH"] = configPath;
    const config = loadConfig([]);

    expect(config.tools).toEqual({ edgeworkers: ["get*"], edgekv: [] });

    rmSync(dir, { recursive: true });
  });

  it("tolerates \"tools\": null in the config file", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({ tools: null }));

    process.env["MCP_CONFIG_PATH"] = configPath;
    const config = loadConfig([]);

    expect(config.tools).toEqual({ edgeworkers: ["*"], edgekv: ["*"] });

    rmSync(dir, { recursive: true });
  });

  it("partial tools object with only edgeworkers keeps edgekv default", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({ tools: { edgeworkers: ["get*"] } }));

    process.env["MCP_CONFIG_PATH"] = configPath;
    const config = loadConfig([]);

    expect(config.tools).toEqual({ edgeworkers: ["get*"], edgekv: ["*"] });

    rmSync(dir, { recursive: true });
  });

  it("partial tools object with only edgekv keeps edgeworkers default", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({ tools: { edgekv: ["list*"] } }));

    process.env["MCP_CONFIG_PATH"] = configPath;
    const config = loadConfig([]);

    expect(config.tools).toEqual({ edgeworkers: ["*"], edgekv: ["list*"] });

    rmSync(dir, { recursive: true });
  });

  it("merges partial config file with defaults", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({ edgerc: "/custom/.edgerc" }));

    process.env["MCP_CONFIG_PATH"] = configPath;
    const config = loadConfig([]);

    expect(config.edgerc).toBe("/custom/.edgerc");
    expect(config.section).toBe("default");
    expect(config.tools.edgeworkers).toEqual(["*"]);

    rmSync(dir, { recursive: true });
  });

  it("MCP_EDGERC_PATH overrides edgerc", () => {
    process.env["MCP_CONFIG_PATH"] = "/nonexistent/path/mcp.config.json";
    process.env["MCP_EDGERC_PATH"] = "/env/.edgerc";
    const config = loadConfig([]);
    expect(config.edgerc).toBe("/env/.edgerc");
  });

  it("MCP_EDGERC_SECTION overrides section", () => {
    process.env["MCP_CONFIG_PATH"] = "/nonexistent/path/mcp.config.json";
    process.env["MCP_EDGERC_SECTION"] = "staging";
    const config = loadConfig([]);
    expect(config.section).toBe("staging");
  });

  it("env vars win over config file values", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(
      configPath,
      JSON.stringify({ edgerc: "/file/.edgerc", section: "prod" }),
    );

    process.env["MCP_CONFIG_PATH"] = configPath;
    process.env["MCP_EDGERC_PATH"] = "/env/.edgerc";
    const config = loadConfig([]);

    expect(config.edgerc).toBe("/env/.edgerc");
    expect(config.section).toBe("prod");

    rmSync(dir, { recursive: true });
  });

  it("--config CLI arg merges on top of everything", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({ section: "from-cli" }));

    process.env["MCP_CONFIG_PATH"] = "/nonexistent/path/mcp.config.json";
    const config = loadConfig(["--config", configPath]);

    expect(config.section).toBe("from-cli");

    rmSync(dir, { recursive: true });
  });

  it("accountSwitchKey is undefined by default", () => {
    process.env["MCP_CONFIG_PATH"] = "/nonexistent/path/mcp.config.json";
    const config = loadConfig([]);
    expect(config.accountSwitchKey).toBeUndefined();
  });

  it("MCP_ACCOUNT_SWITCH_KEY env var sets accountSwitchKey", () => {
    process.env["MCP_CONFIG_PATH"] = "/nonexistent/path/mcp.config.json";
    process.env["MCP_ACCOUNT_SWITCH_KEY"] = "ABC-123XYZ";
    const config = loadConfig([]);
    expect(config.accountSwitchKey).toBe("ABC-123XYZ");
  });

  it("accountSwitchKey in config file is merged", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({ accountSwitchKey: "FILE-KEY-456" }));

    process.env["MCP_CONFIG_PATH"] = configPath;
    const config = loadConfig([]);

    expect(config.accountSwitchKey).toBe("FILE-KEY-456");

    rmSync(dir, { recursive: true });
  });

  it("MCP_ACCOUNT_SWITCH_KEY env var overrides accountSwitchKey in config file", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({ accountSwitchKey: "FILE-KEY-456" }));

    process.env["MCP_CONFIG_PATH"] = configPath;
    process.env["MCP_ACCOUNT_SWITCH_KEY"] = "ENV-KEY-789";
    const config = loadConfig([]);

    expect(config.accountSwitchKey).toBe("ENV-KEY-789");

    rmSync(dir, { recursive: true });
  });

  it("--config CLI arg accountSwitchKey overrides env var", () => {
    const dir = join(tmpdir(), `mcp-test-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({ accountSwitchKey: "CLI-KEY-000" }));

    process.env["MCP_CONFIG_PATH"] = "/nonexistent/path/mcp.config.json";
    process.env["MCP_ACCOUNT_SWITCH_KEY"] = "ENV-KEY-789";
    const config = loadConfig(["--config", configPath]);

    expect(config.accountSwitchKey).toBe("CLI-KEY-000");

    rmSync(dir, { recursive: true });
  });
});

describe("uploadRoots / downloadRoots", () => {
  it("defaults to empty (operations disabled)", () => {
    process.env["MCP_CONFIG_PATH"] = "/nonexistent/path/mcp.config.json";
    const config = loadConfig([]);
    expect(config.uploadRoots).toEqual([]);
    expect(config.downloadRoots).toEqual([]);
  });

  it("reads folders from the config file, expands ~, and drops invalid entries", () => {
    const dir = join(tmpdir(), `mcp-test-roots-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const configPath = join(dir, "mcp.config.json");
    writeFileSync(configPath, JSON.stringify({
      uploadRoots: ["/a/b", "~/work", 5, "", null],
      downloadRoots: "/not/an/array",
    }));
    process.env["MCP_CONFIG_PATH"] = configPath;
    const config = loadConfig([]);
    expect(config.uploadRoots).toEqual(["/a/b", join(homedir(), "work")]);
    expect(config.downloadRoots).toEqual([]);
    rmSync(dir, { recursive: true });
  });
});
