import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import {
  edgegridRequest,
  okResult,
  errResult,
  abortResult,
  accountSwitchKeyShape,
} from "../../utils/client.js";

const listSchema = z.object({
  groupId: z.number().optional().describe("Filter by group ID"),
  resourceTierId: z.number().optional().describe("Filter by resource tier ID"),
  ...accountSwitchKeyShape,
});

function listEdgeworkers(config: McpConfig): ToolDefinition {
  return {
    name: "listEdgeworkers",
    description:
      "List all EdgeWorker IDs for the account. Optionally filter by groupId or resourceTierId.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = listSchema.parse(input);
        const qs: Record<string, unknown> = {};
        if (parsed.groupId !== undefined) qs.groupId = parsed.groupId;
        if (parsed.resourceTierId !== undefined) qs.resourceTierId = parsed.resourceTierId;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(config, "GET", "/edgeworkers/v1/ids", { qs });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const getSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  ...accountSwitchKeyShape,
});

function getEdgeworker(config: McpConfig): ToolDefinition {
  return {
    name: "getEdgeworker",
    description: "Get details for a specific EdgeWorker ID.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}`,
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
  groupId: z.number().describe("The group ID to associate the EdgeWorker with"),
  name: z.string().describe("A human-readable name for the EdgeWorker"),
  resourceTierId: z.number().describe("The resource tier ID for the EdgeWorker"),
  description: z.string().optional().describe("Optional description"),
  ...accountSwitchKeyShape,
});

function createEdgeworker(config: McpConfig): ToolDefinition {
  return {
    name: "createEdgeworker",
    description: "Create a new EdgeWorker ID.",
    inputSchema: createSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = createSchema.parse(input);
        const body: Record<string, unknown> = {
          groupId: parsed.groupId,
          name: parsed.name,
          resourceTierId: parsed.resourceTierId,
        };
        if (parsed.description !== undefined) body.description = parsed.description;
        const result = await edgegridRequest(config, "POST", "/edgeworkers/v1/ids", {
          body,
          qs: { accountSwitchKey: parsed.accountSwitchKey },
        });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const updateSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID to update"),
  groupId: z.number().describe("The group ID to associate the EdgeWorker with"),
  name: z.string().describe("Updated human-readable name for the EdgeWorker"),
  description: z.string().optional().describe("Optional updated description"),
  ...accountSwitchKeyShape,
});

function updateEdgeworker(config: McpConfig): ToolDefinition {
  return {
    name: "updateEdgeworker",
    description: "Update the name, group, or description of an existing EdgeWorker ID.",
    inputSchema: updateSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = updateSchema.parse(input);
        const body: Record<string, unknown> = {
          groupId: parsed.groupId,
          name: parsed.name,
        };
        if (parsed.description !== undefined) body.description = parsed.description;
        const result = await edgegridRequest(
          config,
          "PUT",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}`,
          { body, qs: { accountSwitchKey: parsed.accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const deleteSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID to delete"),
  confirm: z
    .boolean()
    .describe("Must be true to confirm this destructive operation. Set to true to proceed."),
  ...accountSwitchKeyShape,
});

function deleteEdgeworker(config: McpConfig): ToolDefinition {
  return {
    name: "deleteEdgeworker",
    description:
      "Permanently delete an EdgeWorker ID and all its associated data. Requires confirm: true.",
    inputSchema: deleteSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, confirm, accountSwitchKey } = deleteSchema.parse(input);
        if (!confirm) return abortResult("deleteEdgeworker");
        await edgegridRequest(config, "DELETE", `/edgeworkers/v1/ids/${edgeWorkerId}`, {
          qs: { accountSwitchKey },
        });
        return okResult({ message: `EdgeWorker ${edgeWorkerId} deleted successfully.` });
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const cloneSchema = z.object({
  edgeWorkerId: z.number().describe("The source EdgeWorker ID to clone"),
  groupId: z.number().describe("The group ID for the cloned EdgeWorker"),
  name: z.string().describe("Name for the cloned EdgeWorker"),
  resourceTierId: z
    .number()
    .describe("The resource tier ID for the clone (can differ from source)"),
  description: z.string().optional().describe("Optional description for the clone"),
  ...accountSwitchKeyShape,
});

function cloneEdgeworker(config: McpConfig): ToolDefinition {
  return {
    name: "cloneEdgeworker",
    description:
      "Clone an existing EdgeWorker ID. Useful for moving an EdgeWorker to a different resource tier.",
    inputSchema: cloneSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = cloneSchema.parse(input);
        const body: Record<string, unknown> = {
          groupId: parsed.groupId,
          name: parsed.name,
          resourceTierId: parsed.resourceTierId,
        };
        if (parsed.description !== undefined) body.description = parsed.description;
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}/clone`,
          { body, qs: { accountSwitchKey: parsed.accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const getResourceTierSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  ...accountSwitchKeyShape,
});

function getEdgeworkerResourceTier(config: McpConfig): ToolDefinition {
  return {
    name: "getEdgeworkerResourceTier",
    description: "Get the resource tier associated with a specific EdgeWorker ID.",
    inputSchema: getResourceTierSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, accountSwitchKey } = getResourceTierSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/resource-tier`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Ids: ToolSet = {
  all: (config) => [
    listEdgeworkers(config),
    getEdgeworker(config),
    createEdgeworker(config),
    updateEdgeworker(config),
    deleteEdgeworker(config),
    cloneEdgeworker(config),
    getEdgeworkerResourceTier(config),
  ],
};
