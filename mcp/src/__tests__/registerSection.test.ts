import { describe, it, expect, vi, beforeEach } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpConfig } from "../config.js";
import type { ToolDefinition } from "../tools/types.js";
import { edgegridRequest, okResult } from "../utils/client.js";
import { registerTools } from "../tools/register.js";

const { MockEdgeGrid, mockAuth, mockSend, receivedInputs } = vi.hoisted(() => ({
  MockEdgeGrid: vi.fn(),
  mockAuth: vi.fn(),
  mockSend: vi.fn(),
  receivedInputs: [] as unknown[],
}));

vi.mock("akamai-edgegrid", () => ({ default: MockEdgeGrid }));

// A fake tool that records the input it receives and makes one EdgeGrid request.
vi.mock("../tools/edgeworkers/index.js", () => ({
  makeEdgeworkersTools: (config: McpConfig): ToolDefinition[] => [
    {
      name: "fakeTool",
      description: "fake",
      inputSchema: {},
      handler: async (input: unknown) => {
        receivedInputs.push(input);
        await edgegridRequest(config, "GET", "/x");
        return okResult({});
      },
    },
  ],
}));
vi.mock("../tools/edgekv/index.js", () => ({ makeEdgeKVTools: (): ToolDefinition[] => [] }));

const config: McpConfig = {
  edgerc: "/fake/.edgerc",
  section: "default",
  tools: { edgeworkers: ["*"], edgekv: ["*"] },
  uploadRoots: [],
  downloadRoots: [],
};

type Callback = (args: Record<string, unknown>) => Promise<unknown>;

/** Register tools against a fake server and return the captured tool config and callback. */
function captureTool(): { inputSchema: Record<string, unknown>; callback: Callback } {
  let captured: { inputSchema: Record<string, unknown>; callback: Callback } | undefined;
  const server = {
    registerTool: (_name: string, cfg: { inputSchema: Record<string, unknown> }, cb: Callback) => {
      captured = { inputSchema: cfg.inputSchema, callback: cb };
    },
  } as unknown as McpServer;
  registerTools(server, config);
  if (!captured) throw new Error("tool not registered");
  return captured;
}

beforeEach(() => {
  vi.clearAllMocks();
  receivedInputs.length = 0;
  // eslint-disable-next-line prefer-arrow-callback -- constructor mock requires function keyword
  MockEdgeGrid.mockImplementation(function ctor() {
    return { auth: mockAuth };
  });
  mockAuth.mockReturnValue({ send: mockSend });
  mockSend.mockImplementation((cb: (err: null, res: undefined, body: string) => void) => {
    cb(null, undefined, "{}");
  });
});

describe("registerTools section handling", () => {
  it("adds an optional section to the registered input schema", () => {
    expect(captureTool().inputSchema).toHaveProperty("section");
  });

  it("uses the section argument for the EdgeGrid client and strips it from handler input", async () => {
    await captureTool().callback({ section: "other", foo: "bar" });
    expect(MockEdgeGrid).toHaveBeenCalledWith({ path: "/fake/.edgerc", section: "other" });
    expect(receivedInputs).toEqual([{ foo: "bar" }]);
  });

  it("falls back to the configured section when none is passed", async () => {
    await captureTool().callback({ foo: "bar" });
    expect(MockEdgeGrid).toHaveBeenCalledWith({ path: "/fake/.edgerc", section: "default" });
    expect(receivedInputs).toEqual([{ foo: "bar" }]);
  });
});
