import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridRequest, okResult, errResult, accountSwitchKeyShape } from "../../utils/client.js";

const emptySchema = z.object({
  ...accountSwitchKeyShape,
});

function listEdgeKVGroups(config: McpConfig): ToolDefinition {
  return {
    name: "listEdgeKVGroups",
    description:
      "List all permission groups that have EdgeKV capabilities assigned, along with their " +
      "specific capabilities (read, write, delete data; manage namespaces and tokens).",
    inputSchema: emptySchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { accountSwitchKey } = emptySchema.parse(input);
        const result = await edgegridRequest(config, "GET", "/edgekv/v1/auth/groups", {
          qs: { accountSwitchKey },
        });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const getSchema = z.object({
  groupId: z.number().describe("The permission group ID"),
  ...accountSwitchKeyShape,
});

function getEdgeKVGroup(config: McpConfig): ToolDefinition {
  return {
    name: "getEdgeKVGroup",
    description: "Get details for a specific permission group, including its EdgeKV capabilities.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { groupId, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgekv/v1/auth/groups/${groupId}`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Groups: ToolSet = {
  all: (config) => [listEdgeKVGroups(config), getEdgeKVGroup(config)],
};
