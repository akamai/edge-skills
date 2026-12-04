import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import {
  edgegridRequest,
  okResult,
  errResult,
  abortResult,
  edgeKvName,
  accountSwitchKeyShape,
} from "../../utils/client.js";

const listSchema = z.object({
  includeExpired: z
    .boolean()
    .optional()
    .describe("Set to true to include expired tokens in the results"),
  ...accountSwitchKeyShape,
});

function listEdgeKVTokens(config: McpConfig): ToolDefinition {
  return {
    name: "listEdgeKVTokens",
    description: "List EdgeKV access tokens for the account.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = listSchema.parse(input);
        const qs: Record<string, unknown> = {};
        if (parsed.includeExpired !== undefined) qs.includeExpired = parsed.includeExpired;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(config, "GET", "/edgekv/v1/tokens", { qs });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const getSchema = z.object({
  tokenName: edgeKvName(32).describe("The token name"),
  ...accountSwitchKeyShape,
});

function getEdgeKVToken(config: McpConfig): ToolDefinition {
  return {
    name: "getEdgeKVToken",
    description: "Download a specific EdgeKV access token by name.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { tokenName, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgekv/v1/tokens/${tokenName}`,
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
  name: edgeKvName(32)
    .describe("Token name (1–32 characters). Used to identify and retrieve the token."),
  expiry: z
    .string()
    .describe("ISO 8601 expiry date for the token (e.g. 2025-12-31T00:00:00Z)"),
  namespacePermissions: z
    .record(edgeKvName(32), z.array(z.enum(["r", "w", "d"])))
    .describe(
      "Namespace permission map. Keys are namespace names; values are arrays of permissions: " +
        "'r' (read), 'w' (write), 'd' (delete).",
    ),
  restrictToEdgeWorkerIds: z
    .array(z.string())
    .optional()
    .describe("Restrict token usage to specific EdgeWorker IDs"),
  ...accountSwitchKeyShape,
});

function createEdgeKVToken(config: McpConfig): ToolDefinition {
  return {
    name: "createEdgeKVToken",
    description:
      "Create a new EdgeKV access token. Tokens grant EdgeWorkers scoped access to namespaces. " +
      "Token activation is asynchronous — check tokenActivationStatus in the response.",
    inputSchema: createSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = createSchema.parse(input);
        const body: Record<string, unknown> = {
          name: parsed.name,
          allowOnProduction: false,
          allowOnStaging: true,
          expiry: parsed.expiry,
          namespacePermissions: parsed.namespacePermissions,
        };
        if (parsed.restrictToEdgeWorkerIds !== undefined)
          body.restrictToEdgeWorkerIds = parsed.restrictToEdgeWorkerIds;
        const result = await edgegridRequest(config, "POST", "/edgekv/v1/tokens", {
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

const deleteSchema = z.object({
  tokenName: edgeKvName(32).describe("The token name to revoke"),
  confirm: z
    .boolean()
    .describe(
      "Must be true to confirm this irreversible operation. Revoking a token cannot be undone. Set to true to proceed.",
    ),
  ...accountSwitchKeyShape,
});

function deleteEdgeKVToken(config: McpConfig): ToolDefinition {
  return {
    name: "deleteEdgeKVToken",
    description:
      "Permanently revoke an EdgeKV access token. This operation is irreversible. Requires confirm: true.",
    inputSchema: deleteSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { tokenName, confirm, accountSwitchKey } = deleteSchema.parse(input);
        if (!confirm) return abortResult("deleteEdgeKVToken");
        const result = await edgegridRequest(
          config,
          "DELETE",
          `/edgekv/v1/tokens/${tokenName}`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const refreshSchema = z.object({
  tokenName: edgeKvName(32).describe("The token name to refresh"),
  ...accountSwitchKeyShape,
});

function refreshEdgeKVToken(config: McpConfig): ToolDefinition {
  return {
    name: "refreshEdgeKVToken",
    description:
      "Manually trigger an early refresh of an EdgeKV access token before its scheduled refresh date.",
    inputSchema: refreshSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { tokenName, accountSwitchKey } = refreshSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgekv/v1/tokens/${tokenName}/refresh`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Tokens: ToolSet = {
  all: (config) => [
    listEdgeKVTokens(config),
    getEdgeKVToken(config),
    createEdgeKVToken(config),
    deleteEdgeKVToken(config),
    refreshEdgeKVToken(config),
  ],
};
