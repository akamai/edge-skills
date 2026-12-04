import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridRequest, okResult, errResult, accountSwitchKeyShape } from "../../utils/client.js";

const emptySchema = z.object({
  ...accountSwitchKeyShape,
});

function getEdgeKVInitializeStatus(config: McpConfig): ToolDefinition {
  return {
    name: "getEdgeKVInitializeStatus",
    description:
      "Get the EdgeKV initialization status for the account. Shows whether EdgeKV has been " +
      "initialized, along with CP code, production/staging status, and data access policy.",
    inputSchema: emptySchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { accountSwitchKey } = emptySchema.parse(input);
        const result = await edgegridRequest(config, "GET", "/edgekv/v1/initialize", {
          qs: { accountSwitchKey },
        });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

function initializeEdgeKV(config: McpConfig): ToolDefinition {
  return {
    name: "initializeEdgeKV",
    description:
      "Initialize EdgeKV for the account. This is a one-time operation that creates the " +
      "default namespace and CP code. Safe to call if already initialized — returns current status.",
    inputSchema: emptySchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { accountSwitchKey } = emptySchema.parse(input);
        const result = await edgegridRequest(config, "PUT", "/edgekv/v1/initialize", {
          qs: { accountSwitchKey },
        });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Status: ToolSet = {
  all: (config) => [getEdgeKVInitializeStatus(config), initializeEdgeKV(config)],
};
