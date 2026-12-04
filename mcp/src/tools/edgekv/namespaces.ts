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
  ...accountSwitchKeyShape,
});

function listEdgeKVNamespaces(config: McpConfig): ToolDefinition {
  return {
    name: "listEdgeKVNamespaces",
    description: "List all EdgeKV namespaces on the specified network.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { network, accountSwitchKey } = listSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgekv/v1/networks/${network}/namespaces`,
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
  network: networkSchema.describe("Network to query: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID"),
  ...accountSwitchKeyShape,
});

function getEdgeKVNamespace(config: McpConfig): ToolDefinition {
  return {
    name: "getEdgeKVNamespace",
    description: "Get details for a specific EdgeKV namespace.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { network, namespaceId, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgekv/v1/networks/${network}/namespaces/${namespaceId}`,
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
  network: networkSchema.describe("Network to create the namespace on: staging only"),
  namespace: edgeKvName(32).describe("The namespace ID (name, 1–32 chars)"),
  retentionInSeconds: z
    .number()
    .optional()
    .describe("Data retention period in seconds. 0 means indefinite retention."),
  geoLocation: z
    .enum(["US", "EU", "JP", "GLOBAL"])
    .optional()
    .describe("Data storage location. Write-once — cannot be changed after creation."),
  groupId: z.number().optional().describe("Access control group ID for this namespace"),
  dataAccessPolicy: z
    .object({
      restrictDataAccess: z
        .boolean()
        .describe("Whether to restrict data access for this namespace"),
      policyType: z.string().optional().describe("Policy type"),
    })
    .optional()
    .describe("Data access policy for this namespace"),
  ...accountSwitchKeyShape,
});

function createEdgeKVNamespace(config: McpConfig): ToolDefinition {
  return {
    name: "createEdgeKVNamespace",
    description: "Create a new EdgeKV namespace on the specified network.",
    inputSchema: createSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = createSchema.parse(input);
        const body: Record<string, unknown> = { namespace: parsed.namespace };
        if (parsed.retentionInSeconds !== undefined)
          body.retentionInSeconds = parsed.retentionInSeconds;
        if (parsed.geoLocation !== undefined) body.geoLocation = parsed.geoLocation;
        if (parsed.groupId !== undefined) body.groupId = parsed.groupId;
        if (parsed.dataAccessPolicy !== undefined)
          body.dataAccessPolicy = parsed.dataAccessPolicy;
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgekv/v1/networks/${parsed.network}/namespaces`,
          { body, qs: { accountSwitchKey: parsed.accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const updateSchema = z.object({
  network: networkSchema.describe("Network to update the namespace on: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID to update"),
  retentionInSeconds: z
    .number()
    .describe("Data retention period in seconds. 0 means indefinite retention."),
  dataAccessPolicy: z
    .object({
      restrictDataAccess: z
        .boolean()
        .describe("Whether to restrict data access for this namespace"),
      policyType: z.string().optional().describe("Policy type"),
    })
    .optional()
    .describe("Updated data access policy"),
  ...accountSwitchKeyShape,
});

function updateEdgeKVNamespace(config: McpConfig): ToolDefinition {
  return {
    name: "updateEdgeKVNamespace",
    description: "Update an EdgeKV namespace's retention period or data access policy.",
    inputSchema: updateSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = updateSchema.parse(input);
        const body: Record<string, unknown> = {
          retentionInSeconds: parsed.retentionInSeconds,
        };
        if (parsed.dataAccessPolicy !== undefined)
          body.dataAccessPolicy = parsed.dataAccessPolicy;
        const result = await edgegridRequest(
          config,
          "PUT",
          `/edgekv/v1/networks/${parsed.network}/namespaces/${parsed.namespaceId}`,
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
  network: networkSchema.describe("Network to delete the namespace from: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID to delete"),
  confirm: z
    .boolean()
    .describe(
      "Must be true to confirm this destructive operation. Schedules deletion of the namespace and all its data. Set to true to proceed.",
    ),
  ...accountSwitchKeyShape,
});

function deleteEdgeKVNamespace(config: McpConfig): ToolDefinition {
  return {
    name: "deleteEdgeKVNamespace",
    description:
      "Schedule deletion of an EdgeKV namespace and all its data. The deletion is asynchronous " +
      "(returns 202). Requires confirm: true.",
    inputSchema: deleteSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { network, namespaceId, confirm, accountSwitchKey } = deleteSchema.parse(input);
        if (!confirm) return abortResult("deleteEdgeKVNamespace");
        const result = await edgegridRequest(
          config,
          "DELETE",
          `/edgekv/v1/networks/${network}/namespaces/${namespaceId}`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const listGroupsSchema = z.object({
  network: networkSchema.describe("Network to query: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID"),
  ...accountSwitchKeyShape,
});

function listEdgeKVNamespaceGroups(config: McpConfig): ToolDefinition {
  return {
    name: "listEdgeKVNamespaceGroups",
    description: "List all groups (item key prefixes) within an EdgeKV namespace.",
    inputSchema: listGroupsSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { network, namespaceId, accountSwitchKey } = listGroupsSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgekv/v1/networks/${network}/namespaces/${namespaceId}/groups`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const reauthorizeSchema = z.object({
  namespaceId: edgeKvName(32).describe("The namespace ID to reauthorize"),
  groupId: z.number().describe("The new access control group ID for this namespace"),
  ...accountSwitchKeyShape,
});

function reauthorizeEdgeKVNamespace(config: McpConfig): ToolDefinition {
  return {
    name: "reauthorizeEdgeKVNamespace",
    description: "Reauthorize an EdgeKV namespace by moving it to a different access group.",
    inputSchema: reauthorizeSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { namespaceId, groupId, accountSwitchKey } = reauthorizeSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "PUT",
          `/edgekv/v1/auth/namespaces/${namespaceId}`,
          { body: { groupId }, qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const dataAccessPolicySchema = z.object({
  restrictDataAccess: z
    .boolean()
    .describe("Whether to restrict data access globally across namespaces"),
  allowNamespacePolicyOverride: z
    .boolean()
    .describe("Whether individual namespaces can override the default data access policy"),
  ...accountSwitchKeyShape,
});

function updateEdgeKVDataAccessPolicy(config: McpConfig): ToolDefinition {
  return {
    name: "updateEdgeKVDataAccessPolicy",
    description:
      "Modify the default data access policy for EdgeKV. Controls whether data access is " +
      "restricted globally and whether per-namespace overrides are permitted.",
    inputSchema: dataAccessPolicySchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = dataAccessPolicySchema.parse(input);
        const result = await edgegridRequest(config, "PUT", "/edgekv/v1/auth/database", {
          body: {
            restrictDataAccess: parsed.restrictDataAccess,
            allowNamespacePolicyOverride: parsed.allowNamespacePolicyOverride,
          },
          qs: { accountSwitchKey: parsed.accountSwitchKey },
        });
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const scheduledDeleteGetSchema = z.object({
  network: networkSchema.describe("Network to query: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID"),
  ...accountSwitchKeyShape,
});

function getEdgeKVScheduledDelete(config: McpConfig): ToolDefinition {
  return {
    name: "getEdgeKVScheduledDelete",
    description: "Get the scheduled deletion time for an EdgeKV namespace.",
    inputSchema: scheduledDeleteGetSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { network, namespaceId, accountSwitchKey } = scheduledDeleteGetSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgekv/v1/networks/${network}/namespaces/${namespaceId}/status/scheduled-delete`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const rescheduleSchema = z.object({
  network: networkSchema.describe("Network: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID"),
  scheduledDeleteTime: z
    .string()
    .describe("ISO 8601 timestamp for when to delete the namespace (e.g. 2024-10-23T16:37:32Z)"),
  ...accountSwitchKeyShape,
});

function rescheduleEdgeKVNamespaceDelete(config: McpConfig): ToolDefinition {
  return {
    name: "rescheduleEdgeKVNamespaceDelete",
    description: "Reschedule the deletion time for a namespace that is already pending deletion.",
    inputSchema: rescheduleSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { network, namespaceId, scheduledDeleteTime, accountSwitchKey } =
          rescheduleSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "PUT",
          `/edgekv/v1/networks/${network}/namespaces/${namespaceId}/status/scheduled-delete`,
          { body: { scheduledDeleteTime }, qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const cancelScheduledDeleteSchema = z.object({
  network: networkSchema.describe("Network: staging only"),
  namespaceId: edgeKvName(32).describe("The namespace ID"),
  confirm: z
    .boolean()
    .describe("Must be true to confirm cancelling the scheduled deletion. Set to true to proceed."),
  ...accountSwitchKeyShape,
});

function cancelEdgeKVNamespaceDelete(config: McpConfig): ToolDefinition {
  return {
    name: "cancelEdgeKVNamespaceDelete",
    description:
      "Cancel a scheduled deletion for an EdgeKV namespace, restoring it to active status. " +
      "Requires confirm: true.",
    inputSchema: cancelScheduledDeleteSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { network, namespaceId, confirm, accountSwitchKey } =
          cancelScheduledDeleteSchema.parse(input);
        if (!confirm) return abortResult("cancelEdgeKVNamespaceDelete");
        const result = await edgegridRequest(
          config,
          "DELETE",
          `/edgekv/v1/networks/${network}/namespaces/${namespaceId}/status/scheduled-delete`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Namespaces: ToolSet = {
  all: (config) => [
    listEdgeKVNamespaces(config),
    getEdgeKVNamespace(config),
    createEdgeKVNamespace(config),
    updateEdgeKVNamespace(config),
    deleteEdgeKVNamespace(config),
    listEdgeKVNamespaceGroups(config),
    reauthorizeEdgeKVNamespace(config),
    updateEdgeKVDataAccessPolicy(config),
    getEdgeKVScheduledDelete(config),
    rescheduleEdgeKVNamespaceDelete(config),
    cancelEdgeKVNamespaceDelete(config),
  ],
};
