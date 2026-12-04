import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridRequest, okResult, errResult, accountSwitchKeyShape } from "../../utils/client.js";

const listSchema = z.object({
  contractId: z.string().optional().describe("Filter resource tiers by contract ID"),
  ...accountSwitchKeyShape,
});

function listResourceTiers(config: McpConfig): ToolDefinition {
  return {
    name: "listResourceTiers",
    description:
      "List available EdgeWorker resource tiers for the account. " +
      "Resource tiers determine the CPU time, memory, and execution limits available to an EdgeWorker.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = listSchema.parse(input);
        const qs: Record<string, unknown> = {};
        if (parsed.contractId !== undefined) qs.contractId = parsed.contractId;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(config, "GET", "/edgeworkers/v1/resource-tiers", {
          qs,
        });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const ResourceTiers: ToolSet = {
  all: (config) => [listResourceTiers(config)],
};
