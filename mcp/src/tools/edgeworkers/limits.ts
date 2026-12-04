import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridRequest, okResult, errResult, accountSwitchKeyShape } from "../../utils/client.js";

const listSchema = z.object({
  ...accountSwitchKeyShape,
});

function listLimits(config: McpConfig): ToolDefinition {
  return {
    name: "listLimits",
    description:
      "List the EdgeWorker resource limits for the account (max EdgeWorker IDs, versions, activations, etc.).",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { accountSwitchKey } = listSchema.parse(input);
        const result = await edgegridRequest(config, "GET", "/edgeworkers/v1/limits", {
          qs: { accountSwitchKey },
        });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Limits: ToolSet = {
  all: (config) => [listLimits(config)],
};
