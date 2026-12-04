import { describe, it, expect, vi, beforeEach } from "vitest";
import type { McpConfig } from "../../config.js";
import { makeEdgeKVTools } from "../../tools/edgekv/index.js";

// ---------------------------------------------------------------------------
// Mock akamai-edgegrid — must use vi.hoisted so variables are available inside
// the vi.mock() factory (which is hoisted before top-level declarations).
// ---------------------------------------------------------------------------
const { MockEdgeGrid, mockAuth, mockSend } = vi.hoisted(() => {
  const mockSend = vi.fn();
  const mockAuth = vi.fn();
  const MockEdgeGrid = vi.fn();
  return { MockEdgeGrid, mockAuth, mockSend };
});

vi.mock("akamai-edgegrid", () => ({ default: MockEdgeGrid }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const testConfig: McpConfig = {
  edgerc: "/fake/.edgerc",
  section: "default",
  tools: { edgeworkers: ["*"], edgekv: ["*"] },
};

function setupMocks(): void {
  // eslint-disable-next-line prefer-arrow-callback -- constructor mock requires function keyword
  MockEdgeGrid.mockImplementation(function mockEdgeGridCtor() {
    return { auth: mockAuth };
  });
  mockAuth.mockReturnValue({ send: mockSend });
}

function mockSuccess(data: unknown): void {
  mockSend.mockImplementation(
    (cb: (err: null, res: undefined, body: string) => void) => {
      cb(null, undefined, JSON.stringify(data));
    },
  );
}

function mockError(message: string): void {
  mockSend.mockImplementation(
    (
      cb: (err: { message: string }, res?: undefined, body?: undefined) => void,
    ) => {
      cb({ message });
    },
  );
}

function parseResult(
  result: Awaited<ReturnType<(typeof makeEdgeKVTools)[0]["handler"]>>,
): unknown {
  const item = result.content[0];
  if (!item || item.type !== "text") throw new Error("expected text content");
  return JSON.parse(item.text);
}

function getText(
  result: Awaited<ReturnType<(typeof makeEdgeKVTools)[0]["handler"]>>,
): string {
  const item = result.content[0];
  if (!item || item.type !== "text") throw new Error("expected text content");
  return item.text;
}

// ---------------------------------------------------------------------------
// Structural tests
// ---------------------------------------------------------------------------
describe("makeEdgeKVTools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("returns 24 tools", () => {
    const tools = makeEdgeKVTools(testConfig);
    expect(tools).toHaveLength(24);
  });

  it("all tools have non-empty name and description", () => {
    for (const tool of makeEdgeKVTools(testConfig)) {
      expect(tool.name.length).toBeGreaterThan(0);
      expect(tool.description.length).toBeGreaterThan(0);
    }
  });

  it("all tool names are unique", () => {
    const names = makeEdgeKVTools(testConfig).map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("all tools have a handler function", () => {
    for (const tool of makeEdgeKVTools(testConfig)) {
      expect(typeof tool.handler).toBe("function");
    }
  });
});

// ---------------------------------------------------------------------------
// Status tools
// ---------------------------------------------------------------------------
describe("getEdgeKVInitializeStatus handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs /edgekv/v1/initialize and returns data", async () => {
    const data = { accountStatus: "INITIALIZED", cpcode: "12345" };
    mockSuccess(data);
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "getEdgeKVInitializeStatus",
    )!;
    const result = await tool.handler({});
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ method: "GET", path: "/edgekv/v1/initialize" }),
    );
    expect(parseResult(result)).toEqual(data);
  });

  it("returns errResult on failure", async () => {
    mockError("not initialized");
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "getEdgeKVInitializeStatus",
    )!;
    const result = await tool.handler({});
    expect(result.isError).toBe(true);
    expect(getText(result)).toMatch(/not initialized/);
  });
});

describe("initializeEdgeKV handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("PUTs /edgekv/v1/initialize", async () => {
    mockSuccess({ accountStatus: "INITIALIZED" });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "initializeEdgeKV",
    )!;
    await tool.handler({});
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ method: "PUT", path: "/edgekv/v1/initialize" }),
    );
  });
});

// ---------------------------------------------------------------------------
// Namespace tools
// ---------------------------------------------------------------------------
describe("listEdgeKVNamespaces handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs correct path for staging network", async () => {
    mockSuccess({ namespaces: [] });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "listEdgeKVNamespaces",
    )!;
    await tool.handler({ network: "staging" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/edgekv/v1/networks/staging/namespaces",
      }),
    );
  });

  it("rejects production network without making an API request", async () => {
    mockSuccess({ namespaces: [] });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "listEdgeKVNamespaces",
    )!;
    const result = await tool.handler({ network: "production" });
    expect(result.isError).toBe(true);
    expect(mockAuth).not.toHaveBeenCalled();
  });
});

describe("getEdgeKVNamespace handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs correct namespace path", async () => {
    const data = { namespaceId: "my-ns", retentionInSeconds: 0 };
    mockSuccess(data);
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "getEdgeKVNamespace",
    )!;
    const result = await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/edgekv/v1/networks/staging/namespaces/my-ns",
      }),
    );
    expect(parseResult(result)).toEqual(data);
  });
});

describe("createEdgeKVNamespace handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("POSTs with required fields", async () => {
    mockSuccess({ namespaceId: "new-ns" });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "createEdgeKVNamespace",
    )!;
    await tool.handler({ network: "staging", namespace: "new-ns" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        path: "/edgekv/v1/networks/staging/namespaces",
        body: expect.objectContaining({ namespace: "new-ns" }),
      }),
    );
  });

  it("includes optional fields when provided", async () => {
    mockSuccess({ namespaceId: "new-ns" });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "createEdgeKVNamespace",
    )!;
    await tool.handler({
      network: "staging",
      namespace: "new-ns",
      retentionInSeconds: 86400,
      geoLocation: "US",
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          retentionInSeconds: 86400,
          geoLocation: "US",
        }),
      }),
    );
  });
});

describe("updateEdgeKVNamespace handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("PUTs correct path with retentionInSeconds", async () => {
    mockSuccess({ namespaceId: "my-ns" });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "updateEdgeKVNamespace",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      retentionInSeconds: 3600,
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "PUT",
        path: "/edgekv/v1/networks/staging/namespaces/my-ns",
        body: expect.objectContaining({ retentionInSeconds: 3600 }),
      }),
    );
  });
});

describe("deleteEdgeKVNamespace handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("aborts when confirm is false", async () => {
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "deleteEdgeKVNamespace",
    )!;
    const result = await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      confirm: false,
    });
    expect(result.isError).toBeFalsy();
    expect(getText(result)).toMatch(/aborted/i);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("DELETEs when confirm is true", async () => {
    mockSend.mockImplementation(
      (cb: (err: null, res: undefined, body: string) => void) => {
        cb(null, undefined, "");
      },
    );
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "deleteEdgeKVNamespace",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      confirm: true,
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "DELETE",
        path: "/edgekv/v1/networks/staging/namespaces/my-ns",
      }),
    );
  });
});

describe("listEdgeKVNamespaceGroups handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs correct groups path", async () => {
    mockSuccess({ groups: ["group1"] });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "listEdgeKVNamespaceGroups",
    )!;
    await tool.handler({ network: "staging", namespaceId: "my-ns" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/edgekv/v1/networks/staging/namespaces/my-ns/groups",
      }),
    );
  });
});

describe("reauthorizeEdgeKVNamespace handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("PUTs to auth/namespaces with groupId body", async () => {
    mockSuccess({});
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "reauthorizeEdgeKVNamespace",
    )!;
    await tool.handler({ namespaceId: "my-ns", groupId: 42 });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "PUT",
        path: "/edgekv/v1/auth/namespaces/my-ns",
        body: { groupId: 42 },
      }),
    );
  });
});

describe("updateEdgeKVDataAccessPolicy handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("PUTs to auth/database with policy body", async () => {
    mockSuccess({});
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "updateEdgeKVDataAccessPolicy",
    )!;
    await tool.handler({
      restrictDataAccess: true,
      allowNamespacePolicyOverride: false,
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "PUT",
        path: "/edgekv/v1/auth/database",
        body: expect.objectContaining({
          restrictDataAccess: true,
          allowNamespacePolicyOverride: false,
        }),
      }),
    );
  });
});

describe("getEdgeKVScheduledDelete handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs staging scheduled-delete path", async () => {
    mockSuccess({ scheduledDeleteTime: "2025-01-01T00:00:00Z" });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "getEdgeKVScheduledDelete",
    )!;
    await tool.handler({ network: "staging", namespaceId: "my-ns" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/edgekv/v1/networks/staging/namespaces/my-ns/status/scheduled-delete",
      }),
    );
  });
});

describe("rescheduleEdgeKVNamespaceDelete handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("PUTs scheduled-delete with new time", async () => {
    mockSuccess({});
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "rescheduleEdgeKVNamespaceDelete",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      scheduledDeleteTime: "2025-06-01T00:00:00Z",
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "PUT",
        path: "/edgekv/v1/networks/staging/namespaces/my-ns/status/scheduled-delete",
        body: { scheduledDeleteTime: "2025-06-01T00:00:00Z" },
      }),
    );
  });
});

describe("cancelEdgeKVNamespaceDelete handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("aborts when confirm is false", async () => {
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "cancelEdgeKVNamespaceDelete",
    )!;
    const result = await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      confirm: false,
    });
    expect(getText(result)).toMatch(/aborted/i);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("DELETEs scheduled-delete when confirm is true", async () => {
    mockSend.mockImplementation(
      (cb: (err: null, res: undefined, body: string) => void) => {
        cb(null, undefined, "");
      },
    );
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "cancelEdgeKVNamespaceDelete",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      confirm: true,
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "DELETE",
        path: "/edgekv/v1/networks/staging/namespaces/my-ns/status/scheduled-delete",
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// Items tools
// ---------------------------------------------------------------------------
describe("listEdgeKVItems handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs correct items path", async () => {
    mockSuccess(["item1", "item2"]);
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "listEdgeKVItems",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      groupId: "my-group",
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/edgekv/v1/networks/staging/namespaces/my-ns/groups/my-group",
      }),
    );
  });

  it("passes maxItems in qs when provided", async () => {
    mockSuccess([]);
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "listEdgeKVItems",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      groupId: "g",
      maxItems: 10,
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        qs: expect.objectContaining({ maxItems: 10 }),
      }),
    );
  });
});

describe("getEdgeKVItem handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs correct item path", async () => {
    mockSuccess("my-value");
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "getEdgeKVItem",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      groupId: "my-group",
      itemId: "my-key",
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/edgekv/v1/networks/staging/namespaces/my-ns/groups/my-group/items/my-key",
      }),
    );
  });
});

describe("path segment validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it.each([
    ["namespaceId", "../../production/x"],
    ["groupId", "a/b"],
    ["itemId", "k?x=1"],
  ])("rejects unsafe %s without making a request", async (field, value) => {
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "getEdgeKVItem",
    )!;
    const input = {
      network: "staging",
      namespaceId: "ns",
      groupId: "g",
      itemId: "k",
      [field]: value,
    };
    const result = await tool.handler(input);
    expect(mockAuth).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).toMatch(/letters, digits/);
  });
});

describe("EdgeKV name grammar boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  const tool = (name: string) =>
    makeEdgeKVTools(testConfig).find((t) => t.name === name)!;

  const tokenBase = {
    expiry: "2030-12-31T00:00:00Z",
    namespacePermissions: { ns: ["r"] },
  };

  // [label, tool, builder(value) -> input, max length]
  const cases: [string, string, (v: string) => Record<string, unknown>, number][] = [
    ["createEdgeKVNamespace.namespace", "createEdgeKVNamespace", (v) => ({ network: "staging", namespace: v }), 32],
    ["createEdgeKVToken.name", "createEdgeKVToken", (v) => ({ ...tokenBase, name: v }), 32],
    ["createEdgeKVToken.namespacePermissions key", "createEdgeKVToken", (v) => ({ name: "tok", expiry: tokenBase.expiry, namespacePermissions: { [v]: ["r"] } }), 32],
    ["getEdgeKVNamespace.namespaceId", "getEdgeKVNamespace", (v) => ({ network: "staging", namespaceId: v }), 32],
    ["getEdgeKVToken.tokenName", "getEdgeKVToken", (v) => ({ tokenName: v }), 32],
    ["getEdgeKVItem.namespaceId", "getEdgeKVItem", (v) => ({ network: "staging", namespaceId: v, groupId: "g", itemId: "k" }), 32],
    ["getEdgeKVItem.groupId", "getEdgeKVItem", (v) => ({ network: "staging", namespaceId: "ns", groupId: v, itemId: "k" }), 128],
    ["getEdgeKVItem.itemId", "getEdgeKVItem", (v) => ({ network: "staging", namespaceId: "ns", groupId: "g", itemId: v }), 512],
  ];

  it.each(cases)("%s accepts max length", async (_l, name, build, max) => {
    mockSuccess({});
    await tool(name).handler(build("a".repeat(max)));
    expect(mockAuth).toHaveBeenCalled();
  });

  it.each(cases)("%s rejects max length + 1", async (_l, name, build, max) => {
    const result = await tool(name).handler(build("a".repeat(max + 1)));
    expect(mockAuth).not.toHaveBeenCalled();
    expect(result.isError).toBe(true);
  });

  it.each(cases)("%s rejects a leading hyphen", async (_l, name, build) => {
    const result = await tool(name).handler(build("-abc"));
    expect(mockAuth).not.toHaveBeenCalled();
    expect(result.isError).toBe(true);
  });

  it.each(cases)("%s accepts interior hyphen and underscore", async (_l, name, build) => {
    mockSuccess({});
    await tool(name).handler(build("a-b_c"));
    expect(mockAuth).toHaveBeenCalled();
  });
});

describe("writeEdgeKVItem handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("PUTs with text/plain content-type for string values", async () => {
    mockSuccess({});
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "writeEdgeKVItem",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      groupId: "my-group",
      itemId: "my-key",
      value: "hello",
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "PUT",
        headers: expect.objectContaining({ "Content-Type": "text/plain" }),
      }),
    );
  });

  it("PUTs with application/json content-type for object values", async () => {
    mockSuccess({});
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "writeEdgeKVItem",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      groupId: "my-group",
      itemId: "my-key",
      value: { foo: "bar" },
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({
          "Content-Type": "application/json",
        }),
      }),
    );
  });
});

describe("deleteEdgeKVItem handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("aborts when confirm is false", async () => {
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "deleteEdgeKVItem",
    )!;
    const result = await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      groupId: "my-group",
      itemId: "my-key",
      confirm: false,
    });
    expect(getText(result)).toMatch(/aborted/i);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("DELETEs correct path when confirm is true", async () => {
    mockSend.mockImplementation(
      (cb: (err: null, res: undefined, body: string) => void) => {
        cb(null, undefined, "");
      },
    );
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "deleteEdgeKVItem",
    )!;
    await tool.handler({
      network: "staging",
      namespaceId: "my-ns",
      groupId: "my-group",
      itemId: "my-key",
      confirm: true,
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "DELETE",
        path: "/edgekv/v1/networks/staging/namespaces/my-ns/groups/my-group/items/my-key",
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// Token tools
// ---------------------------------------------------------------------------
describe("listEdgeKVTokens handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs /edgekv/v1/tokens", async () => {
    mockSuccess({ tokens: [] });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "listEdgeKVTokens",
    )!;
    await tool.handler({});
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/edgekv/v1/tokens" }),
    );
  });

  it("passes includeExpired in qs when true", async () => {
    mockSuccess({ tokens: [] });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "listEdgeKVTokens",
    )!;
    await tool.handler({ includeExpired: true });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        qs: expect.objectContaining({ includeExpired: true }),
      }),
    );
  });
});

describe("getEdgeKVToken handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs correct token path", async () => {
    mockSuccess({ name: "my-token" });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "getEdgeKVToken",
    )!;
    const result = await tool.handler({ tokenName: "my-token" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/edgekv/v1/tokens/my-token" }),
    );
    expect(parseResult(result)).toEqual({ name: "my-token" });
  });
});

describe("createEdgeKVToken handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("POSTs with required fields", async () => {
    mockSuccess({ name: "my-token", tokenActivationStatus: "PENDING" });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "createEdgeKVToken",
    )!;
    await tool.handler({
      name: "my-token",
      allowOnProduction: true,
      allowOnStaging: false,
      expiry: "2026-01-01T00:00:00Z",
      namespacePermissions: { "my-ns": ["r", "w"] },
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        path: "/edgekv/v1/tokens",
        body: expect.objectContaining({
          name: "my-token",
          allowOnProduction: false,
          allowOnStaging: true,
          expiry: "2026-01-01T00:00:00Z",
          namespacePermissions: { "my-ns": ["r", "w"] },
        }),
      }),
    );
  });
});

describe("deleteEdgeKVToken handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("aborts when confirm is false", async () => {
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "deleteEdgeKVToken",
    )!;
    const result = await tool.handler({
      tokenName: "my-token",
      confirm: false,
    });
    expect(getText(result)).toMatch(/aborted/i);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("DELETEs when confirm is true", async () => {
    mockSend.mockImplementation(
      (cb: (err: null, res: undefined, body: string) => void) => {
        cb(null, undefined, "");
      },
    );
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "deleteEdgeKVToken",
    )!;
    await tool.handler({ tokenName: "my-token", confirm: true });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "DELETE",
        path: "/edgekv/v1/tokens/my-token",
      }),
    );
  });
});

describe("refreshEdgeKVToken handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("POSTs to refresh endpoint", async () => {
    mockSuccess({ name: "my-token" });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "refreshEdgeKVToken",
    )!;
    await tool.handler({ tokenName: "my-token" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        path: "/edgekv/v1/tokens/my-token/refresh",
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// Group tools
// ---------------------------------------------------------------------------
describe("listEdgeKVGroups handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs /edgekv/v1/auth/groups", async () => {
    mockSuccess({ groups: [] });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "listEdgeKVGroups",
    )!;
    const result = await tool.handler({});
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/edgekv/v1/auth/groups",
      }),
    );
    expect(parseResult(result)).toEqual({ groups: [] });
  });
});

describe("getEdgeKVGroup handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs correct group path", async () => {
    mockSuccess({ groupId: 42 });
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "getEdgeKVGroup",
    )!;
    const result = await tool.handler({ groupId: 42 });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/edgekv/v1/auth/groups/42" }),
    );
    expect(parseResult(result)).toEqual({ groupId: 42 });
  });
});

// ---------------------------------------------------------------------------
// Error propagation
// ---------------------------------------------------------------------------
describe("error propagation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("returns isError:true when EdgeGrid throws on namespace list", async () => {
    mockError("unauthorized");
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "listEdgeKVNamespaces",
    )!;
    const result = await tool.handler({ network: "staging" });
    expect(result.isError).toBe(true);
    expect(getText(result)).toMatch(/unauthorized/);
  });

  it("returns isError:true when EdgeGrid throws on item get", async () => {
    mockError("not found");
    const tool = makeEdgeKVTools(testConfig).find(
      (t) => t.name === "getEdgeKVItem",
    )!;
    const result = await tool.handler({
      network: "staging",
      namespaceId: "ns",
      groupId: "g",
      itemId: "k",
    });
    expect(result.isError).toBe(true);
    expect(getText(result)).toMatch(/not found/);
  });
});
