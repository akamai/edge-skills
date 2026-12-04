import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ZodRawShape } from "zod";
import type { McpConfig } from "../config.js";

/**
 * Input type for authoring a tool. Bundles name, description, schema, and handler
 * as a single object so tool modules can export one value.
 *
 * The MCP SDK has RegisteredTool (returned by registerTool) but no named type
 * for the input config, so this local type is necessary. The handler receives
 * `unknown` by design — register.ts adapts it to the SDK's ToolCallback when
 * calling server.registerTool().
 */
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: ZodRawShape;
  handler: (input: unknown) => Promise<CallToolResult>;
}

/**
 * An object that groups related tools and produces them given a config.
 * Implemented by each tool-section module (e.g. Activations, Ids, Versions).
 */
export interface ToolSet {
  all: (config: McpConfig) => ToolDefinition[];
}
