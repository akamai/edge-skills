import { describe, it, expect } from "vitest";
import { minimatch } from "minimatch";
import type { ToolDefinition } from "../tools/types.js";

// Test the glob filtering logic in isolation
function filterTools(tools: ToolDefinition[], patterns: string[]): ToolDefinition[] {
  return tools.filter((tool) =>
    patterns.some((pattern) => minimatch(tool.name, pattern)),
  );
}

function makeTool(name: string): ToolDefinition {
  return {
    name,
    description: `Tool ${name}`,
    inputSchema: { shape: {} } as ToolDefinition["inputSchema"],
    handler: (): Promise<{ content: [] }> => Promise.resolve({ content: [] }),
  };
}

const tools = [
  makeTool("getEdgeworker"),
  makeTool("listEdgeworkers"),
  makeTool("createEdgeworker"),
  makeTool("deleteEdgeworker"),
  makeTool("updateEdgeworker"),
];

describe("tool glob filtering", () => {
  it('["*"] registers all tools', () => {
    expect(filterTools(tools, ["*"])).toHaveLength(tools.length);
  });

  it("[] registers no tools", () => {
    expect(filterTools(tools, [])).toHaveLength(0);
  });

  it('["get*"] registers only get-prefixed tools', () => {
    const result = filterTools(tools, ["get*"]);
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe("getEdgeworker");
  });

  it("exact name list registers only exact matches", () => {
    const result = filterTools(tools, ["getEdgeworker", "listEdgeworkers"]);
    expect(result).toHaveLength(2);
    expect(result.map((t) => t.name)).toEqual(["getEdgeworker", "listEdgeworkers"]);
  });

  it("multiple globs union results", () => {
    const result = filterTools(tools, ["get*", "list*"]);
    expect(result).toHaveLength(2);
    expect(result.map((t) => t.name)).toEqual(["getEdgeworker", "listEdgeworkers"]);
  });
});
