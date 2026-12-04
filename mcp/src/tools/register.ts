import { minimatch } from "minimatch";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpConfig } from "../config.js";
import type { ToolDefinition } from "./types.js";
import { makeEdgeworkersTools } from "./edgeworkers/index.js";
import { makeEdgeKVTools } from "./edgekv/index.js";
import { runWithSection, sectionShape } from "../utils/client.js";
import { logger } from "../utils/logger.js";

const registerLog = logger.child({ name: "mcp/register" });

type SectionKey = keyof McpConfig["tools"];

function buildSections(config: McpConfig): Record<SectionKey, ToolDefinition[]> {
  return {
    edgeworkers: makeEdgeworkersTools(config),
    edgekv: makeEdgeKVTools(config),
  };
}

function isToolEnabled(name: string, patterns: string[]): boolean {
  return patterns.some((pattern) => minimatch(name, pattern));
}

export function registerTools(server: McpServer, config: McpConfig): void {
  const sections = buildSections(config);
  for (const [section, tools] of Object.entries(sections) as Array<[SectionKey, ToolDefinition[]]>) {
    const patterns = config.tools[section];
    for (const tool of tools) {
      if (!isToolEnabled(tool.name, patterns)) continue;
      server.registerTool(
        tool.name,
        { description: tool.description, inputSchema: { ...tool.inputSchema, ...sectionShape } },
        async (args) => {
          registerLog.debug({ tool: tool.name, args }, "tool invoked");
          const { section, ...toolArgs } = args as { section?: string };
          const result = await runWithSection(section, () => tool.handler(toolArgs));
          if (result.isError === true) {
            registerLog.error({ tool: tool.name }, "tool error");
          } else {
            registerLog.info({ tool: tool.name }, "tool ok");
          }
          return result;
        },
      );
    }
  }
}
