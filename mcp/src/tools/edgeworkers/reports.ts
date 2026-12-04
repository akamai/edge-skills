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
  ...accountSwitchKeyShape,
});

function listReports(config: McpConfig): ToolDefinition {
  return {
    name: "listReports",
    description: "List available EdgeWorker reports. Note: reports 2 and 4 are deprecated.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { accountSwitchKey } = listSchema.parse(input);
        const result = await edgegridRequest(config, "GET", "/edgeworkers/v1/reports", {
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
  reportId: z
    .number()
    .describe(
      "Report ID. Use listReports to see available IDs. " +
        "1=overview, 3=execution statuses, 5=execution times with percentiles, " +
        "6=memory usage with percentiles, 7=sub-requests.",
    ),
  start: z.string().describe("ISO 8601 start timestamp (e.g. 2022-10-18T14:10:50Z)"),
  end: z.string().describe("ISO 8601 end timestamp (e.g. 2022-10-19T14:10:50Z)"),
  edgeWorker: z
    .string()
    .describe(
      "Filter by EdgeWorker ID or ID-version (e.g. '42' or '42-1.0'). " +
        "For multiple, call the tool multiple times or use comma-separation if supported.",
    ),
  status: z
    .enum([
      "success",
      "genericError",
      "unknownEdgeWorkerId",
      "runtimeError",
      "executionError",
      "timeoutError",
      "resourceLimitHit",
      "cpuTimeoutError",
      "wallTimeoutError",
      "initCpuTimeoutError",
      "initWallTimeoutError",
      "subworkerNotEnabled",
      "subworkersLimitHit",
    ])
    .describe("Filter by execution status"),
  eventHandler: z
    .enum([
      "onClientRequest",
      "onOriginRequest",
      "onOriginResponse",
      "onClientResponse",
      "responseProvider",
      "onBotSegmentAvailable",
    ])
    .optional()
    .describe("Filter by event handler"),
  network: networkSchema.default("staging").describe("Filter by network: staging only"),
  revisionId: z.string().optional().describe("Filter by revision ID (e.g. '3-1')"),
  ...accountSwitchKeyShape,
});

function getReport(config: McpConfig): ToolDefinition {
  return {
    name: "getReport",
    description:
      "Run an EdgeWorker report for a specific time range. Use listReports first to find valid report IDs.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = getSchema.parse(input);
        const qs: Record<string, unknown> = {
          start: parsed.start,
          end: parsed.end,
          edgeWorker: parsed.edgeWorker,
          status: parsed.status,
        };
        if (parsed.eventHandler !== undefined) qs.eventHandler = parsed.eventHandler;
        qs.network = parsed.network;
        if (parsed.revisionId !== undefined) qs.revisionId = parsed.revisionId;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/reports/${parsed.reportId}`,
          { qs },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Reports: ToolSet = {
  all: (config) => [listReports(config), getReport(config)],
};
