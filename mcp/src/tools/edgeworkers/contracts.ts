import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridRequest, okResult, errResult, accountSwitchKeyShape } from "../../utils/client.js";

const listSchema = z.object({
  ...accountSwitchKeyShape,
});

function listContracts(config: McpConfig): ToolDefinition {
  return {
    name: "listContracts",
    description: "List all contract IDs associated with the account that support EdgeWorkers.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { accountSwitchKey } = listSchema.parse(input);
        const result = await edgegridRequest(config, "GET", "/edgeworkers/v1/contracts", {
          qs: { accountSwitchKey },
        });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Contracts: ToolSet = {
  all: (config) => [listContracts(config)],
};
