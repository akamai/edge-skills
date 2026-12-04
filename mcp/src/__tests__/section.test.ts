import { describe, it, expect, vi, beforeEach } from "vitest";
import type { McpConfig } from "../config.js";
import { edgegridRequest, runWithSection, sectionShape } from "../utils/client.js";

const { MockEdgeGrid, mockAuth, mockSend } = vi.hoisted(() => ({
  MockEdgeGrid: vi.fn(),
  mockAuth: vi.fn(),
  mockSend: vi.fn(),
}));

vi.mock("akamai-edgegrid", () => ({ default: MockEdgeGrid }));

const config: McpConfig = {
  edgerc: "/fake/.edgerc",
  section: "default",
  tools: { edgeworkers: ["*"], edgekv: ["*"] },
  uploadRoots: [],
  downloadRoots: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  // eslint-disable-next-line prefer-arrow-callback -- constructor mock requires function keyword
  MockEdgeGrid.mockImplementation(function ctor() {
    return { auth: mockAuth };
  });
  mockAuth.mockReturnValue({ send: mockSend });
  mockSend.mockImplementation((cb: (err: null, res: undefined, body: string) => void) => {
    cb(null, undefined, "{}");
  });
});

describe("per-call .edgerc section", () => {
  it("uses the configured section when no override is set", async () => {
    await edgegridRequest(config, "GET", "/x");
    expect(MockEdgeGrid).toHaveBeenCalledWith({ path: "/fake/.edgerc", section: "default" });
  });

  it("uses the override inside runWithSection", async () => {
    await runWithSection("staging-acct", () => edgegridRequest(config, "GET", "/x"));
    expect(MockEdgeGrid).toHaveBeenCalledWith({ path: "/fake/.edgerc", section: "staging-acct" });
  });

  it("does not leak the override to later calls", async () => {
    await runWithSection("other", () => edgegridRequest(config, "GET", "/x"));
    await edgegridRequest(config, "GET", "/x");
    expect(MockEdgeGrid).toHaveBeenLastCalledWith({ path: "/fake/.edgerc", section: "default" });
  });

  it("keeps concurrent calls isolated", async () => {
    await Promise.all([
      runWithSection("a", () => edgegridRequest(config, "GET", "/x")),
      runWithSection("b", () => edgegridRequest(config, "GET", "/x")),
    ]);
    const sections = MockEdgeGrid.mock.calls.map((c) => (c[0] as { section: string }).section).sort();
    expect(sections).toEqual(["a", "b"]);
  });

  it("rejects an empty section name", () => {
    expect(sectionShape.section.safeParse("  ").success).toBe(false);
    expect(sectionShape.section.safeParse(undefined).success).toBe(true);
  });
});
