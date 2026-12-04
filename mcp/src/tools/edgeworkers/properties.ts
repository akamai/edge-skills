import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridRequest, okResult, errResult, accountSwitchKeyShape } from "../../utils/client.js";

const listSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  activeOnly: z
    .boolean()
    .optional()
    .describe("If true, return only active property associations"),
  details: z
    .boolean()
    .optional()
    .describe("If true, return full property details (hostname, rule tree path, etc.)"),
  ...accountSwitchKeyShape,
});

function listProperties(config: McpConfig): ToolDefinition {
  return {
    name: "listProperties",
    description:
      "List the properties (Akamai delivery configurations) that reference a specific EdgeWorker.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = listSchema.parse(input);
        const qs: Record<string, unknown> = {};
        if (parsed.activeOnly !== undefined) qs.activeOnly = parsed.activeOnly;
        if (parsed.details !== undefined) qs.details = parsed.details;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}/properties`,
          { qs },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Properties: ToolSet = {
  all: (config) => [listProperties(config)],
};
