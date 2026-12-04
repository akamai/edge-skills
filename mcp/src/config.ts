import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface ToolsConfig {
  edgeworkers: string[];
  edgekv: string[];
}

export interface McpConfig {
  edgerc: string;
  section: string;
  accountSwitchKey?: string;
  tools: ToolsConfig;
  /** Folders bundle uploads may be read from. Empty = uploads disabled. Set only via config file. */
  uploadRoots: string[];
  /** Folders bundle downloads may be written to. Empty = downloads disabled. Set only via config file. */
  downloadRoots: string[];
}

const DEFAULTS: McpConfig = {
  edgerc: join(homedir(), ".edgerc"),
  section: "default",
  tools: {
    edgeworkers: ["*"],
    edgekv: ["*"],
  },
  uploadRoots: [],
  downloadRoots: [],
};

function readConfigFile(filePath: string): Partial<McpConfig> {
  const resolved = resolve(filePath.replace(/^~/, homedir()));
  if (!existsSync(resolved)) return {};
  try {
    const raw = readFileSync(resolved, "utf-8");
    return JSON.parse(raw) as Partial<McpConfig>;
  } catch {
    return {};
  }
}

/**
 * Normalize a folder list from an unvalidated config file. Non-arrays and non-string entries are
 * dropped (fail closed); "~" is expanded. Existence and containment are checked at use time.
 */
function normalizeRoots(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .map((v) => v.trim().replace(/^~(?=$|[\\/])/, homedir()));
}

function mergeConfigs(...partials: Array<Partial<McpConfig>>): McpConfig {
  const result: McpConfig = {
    ...DEFAULTS,
    tools: { ...DEFAULTS.tools },
    uploadRoots: [],
    downloadRoots: [],
  };
  for (const partial of partials) {
    if (partial.edgerc !== undefined) result.edgerc = partial.edgerc;
    if (partial.section !== undefined) result.section = partial.section;
    if (partial.accountSwitchKey !== undefined) result.accountSwitchKey = partial.accountSwitchKey;
    if (partial.uploadRoots !== undefined) result.uploadRoots = normalizeRoots(partial.uploadRoots);
    if (partial.downloadRoots !== undefined) result.downloadRoots = normalizeRoots(partial.downloadRoots);
    // Config files are not runtime-validated, so "tools": null is possible.
    if (partial.tools !== undefined && partial.tools !== null) {
      if (partial.tools.edgeworkers !== undefined) result.tools.edgeworkers = partial.tools.edgeworkers;
      if (partial.tools.edgekv !== undefined) result.tools.edgekv = partial.tools.edgekv;
    }
  }
  return result;
}

function parseCliArgs(args: string[]): { configPath: string } | Record<string, never> {
  const configIndex = args.indexOf("--config");
  const configPath = args[configIndex + 1];
  if (configIndex !== -1 && configPath !== undefined) {
    return { configPath };
  }
  return {};
}

export function loadConfig(args: string[] = process.argv.slice(2)): McpConfig {
  const partials: Array<Partial<McpConfig>> = [];

  // Layer 1: config file — MCP_CONFIG_PATH if set, otherwise default location
  const envConfigPath = process.env["MCP_CONFIG_PATH"];
  const defaultConfigPath = join(
    homedir(),
    ".config",
    "edge-skills",
    "mcp.config.json",
  );
  partials.push(readConfigFile(envConfigPath ?? defaultConfigPath));

  // Layer 2: individual env overrides
  const envOverrides: Partial<McpConfig> = {};
  if (process.env["MCP_EDGERC_PATH"]) {
    envOverrides.edgerc = process.env["MCP_EDGERC_PATH"];
  }
  if (process.env["MCP_EDGERC_SECTION"]) {
    envOverrides.section = process.env["MCP_EDGERC_SECTION"];
  }
  if (process.env["MCP_ACCOUNT_SWITCH_KEY"]) {
    envOverrides.accountSwitchKey = process.env["MCP_ACCOUNT_SWITCH_KEY"];
  }
  if (Object.keys(envOverrides).length > 0) {
    partials.push(envOverrides);
  }

  // Layer 3: --config CLI arg
  const cliArgs = parseCliArgs(args);
  if ("configPath" in cliArgs) {
    partials.push(readConfigFile(cliArgs.configPath));
  }

  return mergeConfigs(...partials);
}
