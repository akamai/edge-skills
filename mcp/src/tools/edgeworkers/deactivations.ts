import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import {
  edgegridRequest,
  edgeSkillsClientHeaders,
  okResult,
  errResult,
  networkSchema,
  accountSwitchKeyShape,
} from "../../utils/client.js";

const listSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  version: z.string().optional().describe("Filter deactivations by version"),
  network: networkSchema.default("staging").describe("Filter by network: staging only"),
  ...accountSwitchKeyShape,
});

function listDeactivations(config: McpConfig): ToolDefinition {
  return {
    name: "listDeactivations",
    description:
      "List deactivations for an EdgeWorker, optionally filtered by version or network.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = listSchema.parse(input);
        const qs: Record<string, unknown> = {};
        if (parsed.version !== undefined) qs.version = parsed.version;
        qs.network = parsed.network;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}/deactivations`,
          { qs },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const getSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  deactivationId: z.number().describe("The deactivation ID"),
  ...accountSwitchKeyShape,
});

function getDeactivation(config: McpConfig): ToolDefinition {
  return {
    name: "getDeactivation",
    description: "Get details for a specific deactivation of an EdgeWorker.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, deactivationId, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/deactivations/${deactivationId}`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const deactivateSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID to deactivate"),
  network: networkSchema.describe("Network to deactivate on: staging only"),
  version: z.string().describe("The version to deactivate"),
  note: z.string().optional().describe("Optional note about this deactivation"),
  ...accountSwitchKeyShape,
});

function deactivateEdgeworker(config: McpConfig): ToolDefinition {
  return {
    name: "deactivateEdgeworker",
    description:
      "Deactivate a specific version of an EdgeWorker on STAGING (production is not supported). " +
      "This removes the EdgeWorker from the network but does not delete it.",
    inputSchema: deactivateSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = deactivateSchema.parse(input);
        const body: Record<string, unknown> = {
          network: parsed.network,
          version: parsed.version,
        };
        if (parsed.note !== undefined) body.note = parsed.note;
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}/deactivations`,
          {
            body,
            qs: { accountSwitchKey: parsed.accountSwitchKey },
            headers: edgeSkillsClientHeaders(),
          },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Deactivations: ToolSet = {
  all: (config) => [
    listDeactivations(config),
    getDeactivation(config),
    deactivateEdgeworker(config),
  ],
};
