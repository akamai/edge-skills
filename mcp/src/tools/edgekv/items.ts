import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import {
  edgegridRequest,
  okResult,
  errResult,
  abortResult,
  networkSchema,
  edgeKvName,
  accountSwitchKeyShape,
} from "../../utils/client.js";

const listSchema = z.object({
  network: networkSchema.describe("Network to query: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID"),
  groupId: edgeKvName(128).describe("The group ID (item key prefix)"),
  maxItems: z
    .number()
    .optional()
    .describe("Maximum number of item IDs to return (API limit: 100)"),
  sandboxId: z.string().optional().describe("Sandbox ID for sandbox-scoped reads"),
  ...accountSwitchKeyShape,
});

function listEdgeKVItems(config: McpConfig): ToolDefinition {
  return {
    name: "listEdgeKVItems",
    description:
      "List item IDs within an EdgeKV group. Returns up to 100 item IDs. " +
      "Note: reads are eventually consistent — changes may take up to 10 seconds to appear.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = listSchema.parse(input);
        const qs: Record<string, unknown> = {};
        if (parsed.maxItems !== undefined) qs.maxItems = parsed.maxItems;
        if (parsed.sandboxId !== undefined) qs.sandboxId = parsed.sandboxId;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgekv/v1/networks/${parsed.network}/namespaces/${parsed.namespaceId}/groups/${parsed.groupId}`,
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
  network: networkSchema.describe("Network to query: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID"),
  groupId: edgeKvName(128).describe("The group ID"),
  itemId: edgeKvName(512).describe("The item ID (key)"),
  sandboxId: z.string().optional().describe("Sandbox ID for sandbox-scoped reads"),
  ...accountSwitchKeyShape,
});

function getEdgeKVItem(config: McpConfig): ToolDefinition {
  return {
    name: "getEdgeKVItem",
    description:
      "Read the value of a single EdgeKV item. Returns the raw value (text or JSON). " +
      "Note: reads are eventually consistent — changes may take up to 10 seconds to appear.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = getSchema.parse(input);
        const qs: Record<string, unknown> = {};
        if (parsed.sandboxId !== undefined) qs.sandboxId = parsed.sandboxId;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgekv/v1/networks/${parsed.network}/namespaces/${parsed.namespaceId}/groups/${parsed.groupId}/items/${parsed.itemId}`,
          { qs },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const writeSchema = z.object({
  network: networkSchema.describe("Network to write to: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID"),
  groupId: edgeKvName(128).describe("The group ID"),
  itemId: edgeKvName(512).describe("The item ID (key)"),
  value: z
    .union([z.string(), z.record(z.string(), z.unknown())])
    .describe(
      "Item value. Strings are sent as text/plain; objects are serialized and sent as application/json.",
    ),
  sandboxId: z.string().optional().describe("Sandbox ID for sandbox-scoped writes"),
  ...accountSwitchKeyShape,
});

function writeEdgeKVItem(config: McpConfig): ToolDefinition {
  return {
    name: "writeEdgeKVItem",
    description:
      "Write or upsert an EdgeKV item. Accepts a string value (text/plain) or an object " +
      "(application/json). Creates the item if it does not exist, updates it if it does.",
    inputSchema: writeSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = writeSchema.parse(input);
        const qs: Record<string, unknown> = {};
        if (parsed.sandboxId !== undefined) qs.sandboxId = parsed.sandboxId;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const isString = typeof parsed.value === "string";
        const result = await edgegridRequest(
          config,
          "PUT",
          `/edgekv/v1/networks/${parsed.network}/namespaces/${parsed.namespaceId}/groups/${parsed.groupId}/items/${parsed.itemId}`,
          {
            qs,
            body: isString ? parsed.value : parsed.value,
            headers: {
              "Content-Type": isString ? "text/plain" : "application/json",
            },
          },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const deleteSchema = z.object({
  network: networkSchema.describe("Network to delete from: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID"),
  groupId: edgeKvName(128).describe("The group ID"),
  itemId: edgeKvName(512).describe("The item ID (key) to delete"),
  sandboxId: z.string().optional().describe("Sandbox ID for sandbox-scoped deletes"),
  confirm: z
    .boolean()
    .describe("Must be true to confirm this destructive operation. Set to true to proceed."),
  ...accountSwitchKeyShape,
});

function deleteEdgeKVItem(config: McpConfig): ToolDefinition {
  return {
    name: "deleteEdgeKVItem",
    description:
      "Mark an EdgeKV item for deletion. The deletion is eventually consistent. Requires confirm: true.",
    inputSchema: deleteSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = deleteSchema.parse(input);
        if (!parsed.confirm) return abortResult("deleteEdgeKVItem");
        const qs: Record<string, unknown> = {};
        if (parsed.sandboxId !== undefined) qs.sandboxId = parsed.sandboxId;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(
          config,
          "DELETE",
          `/edgekv/v1/networks/${parsed.network}/namespaces/${parsed.namespaceId}/groups/${parsed.groupId}/items/${parsed.itemId}`,
          { qs },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Items: ToolSet = {
  all: (config) => [
    listEdgeKVItems(config),
    getEdgeKVItem(config),
    writeEdgeKVItem(config),
    deleteEdgeKVItem(config),
  ],
};
