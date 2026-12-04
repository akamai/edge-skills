import type { ToolDefinition } from "./types.js";

export const helloTool: ToolDefinition = {
  name: "hello_world",
  description: "Verify the Edge Skills MCP server is running",
  inputSchema: {},
  handler: (_input: unknown): Promise<{ content: Array<{ type: "text"; text: string }> }> => {
    return Promise.resolve({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            message: "Hello from Edge Skills MCP",
            timestamp: new Date().toISOString(),
          }),
        },
      ],
    });
  },
};
