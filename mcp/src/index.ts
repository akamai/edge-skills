#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import pkg from "../package.json" with { type: "json" };
import { loadConfig } from "./config.js";
import { helloTool } from "./tools/hello.js";
import { registerTools } from "./tools/register.js";
import { setAiHarness } from "./utils/client.js";
import { setupLogger } from "./utils/logger.js";

async function main(): Promise<void> {
  const config = loadConfig(process.argv.slice(2));

  const server = new McpServer(
    { name: pkg.name, version: pkg.version },
    { capabilities: { logging: {} } },
  );

  setupLogger(server);

  server.server.oninitialized = () => setAiHarness(server.server.getClientVersion()?.name);

  // hello_world is always registered — used to verify the server is running
  server.registerTool(
    helloTool.name,
    { description: helloTool.description, inputSchema: helloTool.inputSchema },
    (args) => helloTool.handler(args),
  );

  // Register remaining tools filtered by config globs
  registerTools(server, config);

  const transport = new StdioServerTransport();

  process.on("SIGINT", () => {
    void server.close().then(() => process.exit(0));
  });
  process.on("SIGTERM", () => {
    void server.close().then(() => process.exit(0));
  });

  await server.connect(transport);
}

main().catch((err: unknown) => {
  console.error("Fatal error starting MCP server:", err);
  process.exit(1);
});
