import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import {
  edgegridRequest,
  edgegridUpload,
  edgegridDownload,
  okResult,
  errResult,
  abortResult,
  accountSwitchKeyShape,
  edgeSkillsClientHeaders,
} from "../../utils/client.js";

const listSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  ...accountSwitchKeyShape,
});

function listVersions(config: McpConfig): ToolDefinition {
  return {
    name: "listVersions",
    description: "List all versions of an EdgeWorker.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, accountSwitchKey } = listSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/versions`,
          { qs: { accountSwitchKey }, headers: edgeSkillsClientHeaders() },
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
  version: z.string().describe("The version identifier (e.g. '1', '2')"),
  ...accountSwitchKeyShape,
});

function getVersion(config: McpConfig): ToolDefinition {
  return {
    name: "getVersion",
    description: "Get details for a specific version of an EdgeWorker.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, version, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/versions/${version}`,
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
  edgeWorkerId: z.number().describe("The EdgeWorker ID to create a version for"),
  bundlePath: z
    .string()
    .describe("Absolute path to the local GZIP code bundle file (application/gzip). Must be inside a folder in the uploadRoots setting of the MCP config."),
  ...accountSwitchKeyShape,
});

function createVersion(config: McpConfig): ToolDefinition {
  return {
    name: "createVersion",
    description:
      "Upload a new version of an EdgeWorker code bundle. " +
      "The bundle must be a GZIP-compressed tarball (.tgz) at the specified local file path.",
    inputSchema: createSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, bundlePath, accountSwitchKey } = createSchema.parse(input);
        const result = await edgegridUpload(
          config,
          "POST",
          `/edgeworkers/v1/ids/${edgeWorkerId}/versions`,
          bundlePath,
          { qs: { accountSwitchKey }, headers: edgeSkillsClientHeaders() },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const deleteSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  version: z.string().describe("The version identifier to delete"),
  confirm: z
    .boolean()
    .describe("Must be true to confirm this destructive operation. Set to true to proceed."),
  ...accountSwitchKeyShape,
});

function deleteVersion(config: McpConfig): ToolDefinition {
  return {
    name: "deleteVersion",
    description:
      "Permanently delete a specific version of an EdgeWorker. Requires confirm: true.",
    inputSchema: deleteSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, version, confirm, accountSwitchKey } = deleteSchema.parse(input);
        if (!confirm) return abortResult("deleteVersion");
        await edgegridRequest(
          config,
          "DELETE",
          `/edgeworkers/v1/ids/${edgeWorkerId}/versions/${version}`,
          { qs: { accountSwitchKey } },
        );
        return okResult({
          message: `Version ${version} of EdgeWorker ${edgeWorkerId} deleted successfully.`,
        });
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const downloadSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  version: z.string().describe("The version identifier to download"),
  outputPath: z
    .string()
    .describe("Absolute path of a NEW file for the GZIP bundle. Must be inside a downloadRoots folder of the MCP config; existing files are never overwritten."),
  ...accountSwitchKeyShape,
});

function downloadVersionContent(config: McpConfig): ToolDefinition {
  return {
    name: "downloadVersionContent",
    description:
      "Download the code bundle (GZIP) for a specific EdgeWorker version to a local file.",
    inputSchema: downloadSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, version, outputPath, accountSwitchKey } =
          downloadSchema.parse(input);
        await edgegridDownload(
          config,
          `/edgeworkers/v1/ids/${edgeWorkerId}/versions/${version}/content`,
          outputPath,
          { qs: { accountSwitchKey } },
        );
        return okResult({ message: `Bundle saved to ${outputPath}` });
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Versions: ToolSet = {
  all: (config) => [
    listVersions(config),
    getVersion(config),
    createVersion(config),
    deleteVersion(config),
    downloadVersionContent(config),
  ],
};
