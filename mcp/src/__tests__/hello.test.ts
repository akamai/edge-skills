import { describe, it, expect } from "vitest";
import { helloTool } from "../tools/hello.js";

describe("hello_world tool", () => {
  it("has correct name and description", () => {
    expect(helloTool.name).toBe("hello_world");
    expect(helloTool.description).toBe(
      "Verify the Edge Skills MCP server is running",
    );
  });

  it("returns a message and valid ISO timestamp", async () => {
    const result = await helloTool.handler({});
    expect(result.content).toHaveLength(1);
    const item = result.content[0];
    expect(item).toBeDefined();
    expect(item!.type).toBe("text");
    if (item!.type !== "text") throw new Error("expected text content");
    const parsed = JSON.parse(item.text) as { message: string; timestamp: string };
    expect(parsed.message).toBe("Hello from Edge Skills MCP");
    expect(new Date(parsed.timestamp).toISOString()).toBe(parsed.timestamp);
  });
});
