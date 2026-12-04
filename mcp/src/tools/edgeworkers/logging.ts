import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import {
  edgegridRequest,
  okResult,
  errResult,
  networkSchema,
  accountSwitchKeyShape,
} from "../../utils/client.js";

const listSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  ...accountSwitchKeyShape,
});

function listLoggingOverrides(config: McpConfig): ToolDefinition {
  return {
    name: "listLoggingOverrides",
    description: "List all logging overrides for an EdgeWorker ID.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, accountSwitchKey } = listSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/loggings`,
          { qs: { accountSwitchKey } },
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
  loggingId: z.number().describe("The logging override ID"),
  ...accountSwitchKeyShape,
});

function getLoggingOverride(config: McpConfig): ToolDefinition {
  return {
    name: "getLoggingOverride",
    description: "Get status details for a specific logging override.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, loggingId, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/loggings/${loggingId}`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const createSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  level: z
    .enum(["TRACE", "DEBUG", "INFO", "WARN", "ERROR"])
    .describe("Log level override (default is ERROR without an override)"),
  network: networkSchema.describe("Network to apply the logging override on: staging only"),
  timeout: z
    .string()
    .describe("ISO 8601 timestamp when the override expires (e.g. 2023-10-23T16:37:32Z)"),
  ds2Id: z.number().optional().describe("DataStream 2 stream ID for log delivery"),
  ...accountSwitchKeyShape,
});

function createLoggingOverride(config: McpConfig): ToolDefinition {
  return {
    name: "createLoggingOverride",
    description:
      "Create a logging override for an EdgeWorker ID to change the JavaScript log level " +
      "temporarily for debugging. Overrides expire at the specified timeout.",
    inputSchema: createSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = createSchema.parse(input);
        const body: Record<string, unknown> = {
          level: parsed.level,
          network: parsed.network,
          timeout: parsed.timeout,
          schema: "v1",
        };
        if (parsed.ds2Id !== undefined) body.ds2Id = parsed.ds2Id;
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}/loggings`,
          { body, qs: { accountSwitchKey: parsed.accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Logging: ToolSet = {
  all: (config) => [
    listLoggingOverrides(config),
    getLoggingOverride(config),
    createLoggingOverride(config),
  ],
};
