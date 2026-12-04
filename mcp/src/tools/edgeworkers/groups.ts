import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridRequest, okResult, errResult, accountSwitchKeyShape } from "../../utils/client.js";

const listSchema = z.object({
  ...accountSwitchKeyShape,
});

function listGroups(config: McpConfig): ToolDefinition {
  return {
    name: "listGroups",
    description:
      "List all permission groups available in the account that can be used with EdgeWorkers.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { accountSwitchKey } = listSchema.parse(input);
        const result = await edgegridRequest(config, "GET", "/edgeworkers/v1/groups", {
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
  groupId: z.number().describe("The group ID"),
  ...accountSwitchKeyShape,
});

function getGroup(config: McpConfig): ToolDefinition {
  return {
    name: "getGroup",
    description: "Get details for a specific permission group.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { groupId, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/groups/${groupId}`,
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
  all: (config) => [listGroups(config), getGroup(config)],
};
