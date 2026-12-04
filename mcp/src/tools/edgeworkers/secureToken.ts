import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridRequest, okResult, errResult, accountSwitchKeyShape } from "../../utils/client.js";

const createSchema = z.object({
  propertyId: z.string().describe("The property ID to generate the secure token for"),
  hostname: z.string().describe("The primary hostname for the token"),
  expiry: z.number().describe("Token expiry time in minutes from now"),
  hostnames: z
    .array(z.string())
    .optional()
    .describe("Additional hostnames to include in the token"),
  ...accountSwitchKeyShape,
});

function createSecureToken(config: McpConfig): ToolDefinition {
  return {
    name: "createSecureToken",
    description:
      "Create a JWT authentication token for securing EdgeWorker JavaScript logging. " +
      "Used with DataStream 2 log delivery.",
    inputSchema: createSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = createSchema.parse(input);
        const body: Record<string, unknown> = {
          propertyId: parsed.propertyId,
          hostname: parsed.hostname,
          expiry: parsed.expiry,
        };
        if (parsed.hostnames !== undefined) body.hostnames = parsed.hostnames;
        const result = await edgegridRequest(config, "POST", "/edgeworkers/v1/secure-token", {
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

export const SecureToken: ToolSet = {
  all: (config) => [createSecureToken(config)],
};
