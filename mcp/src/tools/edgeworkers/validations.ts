import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import { edgegridUpload, okResult, errResult, accountSwitchKeyShape } from "../../utils/client.js";

const validateSchema = z.object({
  bundlePath: z
    .string()
    .describe(
      "Absolute path to the local GZIP code bundle file to validate. " +
        "Must be a .tgz or .gz file containing main.js and bundle.json, " +
        "and must be inside a folder in the uploadRoots setting of the MCP config.",
    ),
  ...accountSwitchKeyShape,
});

function validateCodeBundle(config: McpConfig): ToolDefinition {
  return {
    name: "validateCodeBundle",
    description:
      "Validate an EdgeWorker code bundle before uploading it as a new version. " +
      "Returns a list of errors and warnings. The bundle must be a GZIP-compressed tarball.",
    inputSchema: validateSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { bundlePath, accountSwitchKey } = validateSchema.parse(input);
        const result = await edgegridUpload(
          config,
          "POST",
          "/edgeworkers/v1/validations",
          bundlePath,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Validations: ToolSet = {
  all: (config) => [validateCodeBundle(config)],
};
