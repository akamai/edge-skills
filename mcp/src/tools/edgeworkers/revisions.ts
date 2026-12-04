import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import {
  edgegridRequest,
  edgegridDownload,
  okResult,
  errResult,
  accountSwitchKeyShape,
} from "../../utils/client.js";

const listSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  ...accountSwitchKeyShape,
});

function listRevisions(config: McpConfig): ToolDefinition {
  return {
    name: "listRevisions",
    description:
      "List revisions for an EdgeWorker. Revisions are used with Flexible Composition " +
      "to track changes across parent and sub-worker dependencies.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, accountSwitchKey } = listSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/revisions`,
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
  revisionId: z.string().describe("The revision ID (e.g. '5-1')"),
  ...accountSwitchKeyShape,
});

function getRevision(config: McpConfig): ToolDefinition {
  return {
    name: "getRevision",
    description: "Get details for a specific revision of an EdgeWorker.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, revisionId, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/revisions/${revisionId}`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const getBomSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  revisionId: z.string().describe("The revision ID (e.g. '5-1')"),
  ...accountSwitchKeyShape,
});

function getRevisionBom(config: McpConfig): ToolDefinition {
  return {
    name: "getRevisionBom",
    description:
      "Get the Bill of Materials (BOM) for a revision — lists all sub-worker dependencies and their versions.",
    inputSchema: getBomSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, revisionId, accountSwitchKey } = getBomSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/revisions/${revisionId}/bom`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const downloadSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  revisionId: z.string().describe("The revision ID (e.g. '5-1')"),
  outputPath: z
    .string()
    .describe("Absolute path of a NEW file for the combined GZIP bundle. Must be inside a downloadRoots folder of the MCP config; existing files are never overwritten."),
  ...accountSwitchKeyShape,
});

function downloadRevisionContent(config: McpConfig): ToolDefinition {
  return {
    name: "downloadRevisionContent",
    description:
      "Download the combined code bundle (GZIP) for a specific revision to a local file. " +
      "This includes the parent EdgeWorker and all sub-worker dependencies.",
    inputSchema: downloadSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, revisionId, outputPath, accountSwitchKey } =
          downloadSchema.parse(input);
        await edgegridDownload(
          config,
          `/edgeworkers/v1/ids/${edgeWorkerId}/revisions/${revisionId}/content`,
          outputPath,
          { qs: { accountSwitchKey } },
        );
        return okResult({ message: `Revision bundle saved to ${outputPath}` });
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const compareSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  revisionId: z.string().describe("The revision ID to compare against (e.g. '5-1')"),
  compareRevisionId: z.string().describe("The other revision ID to compare with (e.g. '4-1')"),
  ...accountSwitchKeyShape,
});

function compareRevisions(config: McpConfig): ToolDefinition {
  return {
    name: "compareRevisions",
    description:
      "Compare two revisions of an EdgeWorker to see dependency differences between them.",
    inputSchema: compareSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, revisionId, compareRevisionId, accountSwitchKey } =
          compareSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgeworkers/v1/ids/${edgeWorkerId}/revisions/${revisionId}/compare`,
          { body: { revisionId: compareRevisionId }, qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const listActivationsSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  ...accountSwitchKeyShape,
});

function listRevisionActivations(config: McpConfig): ToolDefinition {
  return {
    name: "listRevisionActivations",
    description: "List revision activations for an EdgeWorker (Flexible Composition feature).",
    inputSchema: listActivationsSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, accountSwitchKey } = listActivationsSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/revisions/activations`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const pinSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  revisionId: z.string().describe("The revision ID to pin (e.g. '5-1')"),
  pinNote: z.string().optional().describe("Optional note explaining why this revision is pinned"),
  ...accountSwitchKeyShape,
});

function pinRevision(config: McpConfig): ToolDefinition {
  return {
    name: "pinRevision",
    description:
      "Pin a revision to prevent it from being automatically deactivated during deployments " +
      "(Flexible Composition feature).",
    inputSchema: pinSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = pinSchema.parse(input);
        const body: Record<string, unknown> = {};
        if (parsed.pinNote !== undefined) body.pinNote = parsed.pinNote;
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}/revisions/${parsed.revisionId}/pin`,
          { body, qs: { accountSwitchKey: parsed.accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const unpinSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  revisionId: z.string().describe("The revision ID to unpin (e.g. '5-1')"),
  ...accountSwitchKeyShape,
});

function unpinRevision(config: McpConfig): ToolDefinition {
  return {
    name: "unpinRevision",
    description:
      "Unpin a revision, allowing it to be automatically managed again (Flexible Composition feature).",
    inputSchema: unpinSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, revisionId, accountSwitchKey } = unpinSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgeworkers/v1/ids/${edgeWorkerId}/revisions/${revisionId}/unpin`,
          { body: {}, qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Revisions: ToolSet = {
  all: (config) => [
    listRevisions(config),
    getRevision(config),
    getRevisionBom(config),
    downloadRevisionContent(config),
    compareRevisions(config),
    listRevisionActivations(config),
    pinRevision(config),
    unpinRevision(config),
  ],
};
