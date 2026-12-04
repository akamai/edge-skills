import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { McpConfig } from "../../config.js";
import { makeEdgeworkersTools } from "../../tools/edgeworkers/index.js";
import { edgegridRequestWithMeta } from "../../utils/client.js";
import { RateLimitError } from "../../utils/rateLimit.js";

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
  uploadRoots: [],
  downloadRoots: [],
};

/** Re-wires the mock chain. Called in beforeEach after vi.clearAllMocks(). */
function setupMocks(): void {
  // Regular function (not arrow) so `new MockEdgeGrid()` works as a constructor
  // eslint-disable-next-line prefer-arrow-callback -- constructor mock requires function keyword
  MockEdgeGrid.mockImplementation(function mockEdgeGridCtor() {
    return { auth: mockAuth };
  });
  mockAuth.mockReturnValue({ send: mockSend });
}

/** Simulate a successful EdgeGrid JSON response */
function mockSuccess(data: unknown): void {
  mockSend.mockImplementation((cb: (err: null, res: undefined, body: string) => void) => {
    cb(null, undefined, JSON.stringify(data));
  });
}

/** Simulate an EdgeGrid error (non-2xx / network failure) */
function mockError(message: string): void {
  mockSend.mockImplementation(
    (cb: (err: { message: string }, res?: undefined, body?: undefined) => void) => {
      cb({ message });
    },
  );
}

/** Parse the JSON text from the first content item */
function parseResult(result: Awaited<ReturnType<(typeof makeEdgeworkersTools)[0]["handler"]>>): unknown {
  const item = result.content[0];
  if (!item || item.type !== "text") throw new Error("expected text content");
  return JSON.parse(item.text);
}

function getText(result: Awaited<ReturnType<(typeof makeEdgeworkersTools)[0]["handler"]>>): string {
  const item = result.content[0];
  if (!item || item.type !== "text") throw new Error("expected text content");
  return item.text;
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------
describe("makeEdgeworkersTools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("returns 42 tools", () => {
    const tools = makeEdgeworkersTools(testConfig);
    expect(tools).toHaveLength(42);
  });

  it("all tools have non-empty name and description", () => {
    for (const tool of makeEdgeworkersTools(testConfig)) {
      expect(tool.name.length).toBeGreaterThan(0);
      expect(tool.description.length).toBeGreaterThan(0);
    }
  });

  it("all tool names are unique", () => {
    const names = makeEdgeworkersTools(testConfig).map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("all tools have a handler function", () => {
    for (const tool of makeEdgeworkersTools(testConfig)) {
      expect(typeof tool.handler).toBe("function");
    }
  });
});

describe("listEdgeworkers handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("returns edgeworkers list on success", async () => {
    const data = { edgeWorkerIds: [{ edgeWorkerId: 42, name: "test" }] };
    mockSuccess(data);
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "listEdgeworkers")!;
    const result = await tool.handler({});
    expect(result.isError).toBeFalsy();
    expect(parseResult(result)).toEqual(data);
  });

  it("passes groupId in qs when provided", async () => {
    mockSuccess({ edgeWorkerIds: [] });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "listEdgeworkers")!;
    await tool.handler({ groupId: 123 });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ qs: expect.objectContaining({ groupId: 123 }) }),
    );
  });

  it("uses accountSwitchKey from config when the tool argument is omitted", async () => {
    mockSuccess({ edgeWorkerIds: [] });
    const config: McpConfig = { ...testConfig, accountSwitchKey: "config-key" };
    const tool = makeEdgeworkersTools(config).find((t) => t.name === "listEdgeworkers")!;
    await tool.handler({});
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ qs: { accountSwitchKey: "config-key" } }),
    );
  });

  it("prefers the tool accountSwitchKey over the configured default", async () => {
    mockSuccess({ edgeWorkerIds: [] });
    const config: McpConfig = { ...testConfig, accountSwitchKey: "config-key" };
    const tool = makeEdgeworkersTools(config).find((t) => t.name === "listEdgeworkers")!;
    await tool.handler({ accountSwitchKey: "tool-key" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ qs: { accountSwitchKey: "tool-key" } }),
    );
  });

  it("omits accountSwitchKey when neither the config nor tool provides one", async () => {
    mockSuccess({ edgeWorkerIds: [] });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "listEdgeworkers")!;
    await tool.handler({});
    expect(mockAuth).toHaveBeenCalledWith(expect.not.objectContaining({ qs: expect.anything() }));
  });

  it("returns errResult on failure", async () => {
    mockError("unauthorized");
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "listEdgeworkers")!;
    const result = await tool.handler({});
    expect(result.isError).toBe(true);
  });
});

describe("getEdgeworker handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("calls correct path and returns data", async () => {
    const data = { edgeWorkerId: 42, name: "my-worker" };
    mockSuccess(data);
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "getEdgeworker")!;
    const result = await tool.handler({ edgeWorkerId: 42 });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/edgeworkers/v1/ids/42", method: "GET" }),
    );
    expect(parseResult(result)).toEqual(data);
  });
});

describe("createEdgeworker handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("POSTs to /ids with correct body", async () => {
    const data = { edgeWorkerId: 99, name: "new-worker" };
    mockSuccess(data);
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "createEdgeworker")!;
    await tool.handler({ groupId: 1, name: "new-worker", resourceTierId: 100 });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        path: "/edgeworkers/v1/ids",
        body: expect.objectContaining({ groupId: 1, name: "new-worker", resourceTierId: 100 }),
      }),
    );
  });
});

describe("deleteEdgeworker handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("aborts when confirm is false", async () => {
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "deleteEdgeworker")!;
    const result = await tool.handler({ edgeWorkerId: 42, confirm: false });
    expect(result.isError).toBeFalsy();
    expect(getText(result)).toMatch(/aborted/i);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("deletes when confirm is true", async () => {
    mockSend.mockImplementation((cb: (err: null, res: undefined, body: string) => void) => {
      cb(null, undefined, "");
    });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "deleteEdgeworker")!;
    const result = await tool.handler({ edgeWorkerId: 42, confirm: true });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ method: "DELETE", path: "/edgeworkers/v1/ids/42" }),
    );
    expect(getText(result)).toMatch(/deleted successfully/i);
  });
});

describe("deleteVersion handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("aborts when confirm is false", async () => {
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "deleteVersion")!;
    const result = await tool.handler({ edgeWorkerId: 42, version: "1", confirm: false });
    expect(getText(result)).toMatch(/aborted/i);
  });

  it("deletes when confirm is true", async () => {
    mockSend.mockImplementation((cb: (err: null, res: undefined, body: string) => void) => {
      cb(null, undefined, "");
    });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "deleteVersion")!;
    await tool.handler({ edgeWorkerId: 42, version: "2", confirm: true });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "DELETE",
        path: "/edgeworkers/v1/ids/42/versions/2",
      }),
    );
  });
});

describe("cancelActivation handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("aborts when confirm is false", async () => {
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "cancelActivation")!;
    const result = await tool.handler({ edgeWorkerId: 42, activationId: 7, confirm: false });
    expect(getText(result)).toMatch(/aborted/i);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("checks activation network and cancels only a staging activation", async () => {
    mockSuccess({ network: "STAGING" });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "cancelActivation")!;
    await tool.handler({ edgeWorkerId: 42, activationId: 7, confirm: true });
    expect(mockAuth).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        method: "GET",
        path: "/edgeworkers/v1/ids/42/activations/7",
      }),
    );
    expect(mockAuth).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        method: "DELETE",
        path: "/edgeworkers/v1/ids/42/activations/7",
      }),
    );
  });

  it.each([
    ["production", { network: "PRODUCTION" }],
    ["unknown", {}],
  ])("refuses cancellation when activation network is %s", async (_label, activation) => {
    mockSuccess(activation);
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "cancelActivation")!;
    const result = await tool.handler({ edgeWorkerId: 42, activationId: 7, confirm: true });
    expect(result.isError).toBe(true);
    expect(getText(result)).toMatch(/only activations confirmed on staging/);
    expect(mockAuth).toHaveBeenCalledTimes(1);
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/edgeworkers/v1/ids/42/activations/7",
      }),
    );
  });
});

describe("activateEdgeworker handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("POSTs activation with correct body", async () => {
    mockSuccess({ activationId: 1, status: "PENDING" });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "activateEdgeworker")!;
    await tool.handler({ edgeWorkerId: 42, network: "staging", version: "2" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        path: "/edgeworkers/v1/ids/42/activations",
        body: expect.objectContaining({ network: "staging", version: "2" }),
      }),
    );
  });

  it("rejects production activation without making an API request", async () => {
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "activateEdgeworker")!;
    const result = await tool.handler({ edgeWorkerId: 42, network: "production", version: "2" });
    expect(result.isError).toBe(true);
    expect(mockAuth).not.toHaveBeenCalled();
  });
});

describe("listActivations handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("returns activations list", async () => {
    const data = { activations: [] };
    mockSuccess(data);
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "listActivations")!;
    const result = await tool.handler({ edgeWorkerId: 42 });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ qs: expect.objectContaining({ network: "staging" }) }),
    );
    expect(parseResult(result)).toEqual(data);
  });
});

describe("listGroups handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs /groups and returns data", async () => {
    const data = { groups: [{ groupId: 1, groupName: "Default" }] };
    mockSuccess(data);
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "listGroups")!;
    const result = await tool.handler({});
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ method: "GET", path: "/edgeworkers/v1/groups" }),
    );
    expect(parseResult(result)).toEqual(data);
  });
});

describe("listContracts handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs /contracts", async () => {
    mockSuccess({ contractIds: ["C-1234"] });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "listContracts")!;
    await tool.handler({});
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/edgeworkers/v1/contracts" }),
    );
  });
});

describe("listLimits handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("GETs /limits", async () => {
    mockSuccess({ limits: [] });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "listLimits")!;
    await tool.handler({});
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/edgeworkers/v1/limits" }),
    );
  });
});

let approved: string;
let approvedConfig: McpConfig;
beforeEach(() => {
  approved = realpathSync(mkdtempSync(join(tmpdir(), "ew-approved-")));
  writeFileSync(join(approved, "bundle.tgz"), "fake-bundle");
  approvedConfig = { ...testConfig, uploadRoots: [approved], downloadRoots: [approved] };
});
afterEach(() => rmSync(approved, { recursive: true, force: true }));

describe("createVersion handler (binary upload)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("reads bundle file and POSTs with gzip content-type", async () => {
    mockSuccess({ edgeWorkerId: 42, version: "3" });
    const tool = makeEdgeworkersTools(approvedConfig).find((t) => t.name === "createVersion")!;
    await tool.handler({ edgeWorkerId: 42, bundlePath: join(approved, "bundle.tgz") });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        path: "/edgeworkers/v1/ids/42/versions",
        headers: expect.objectContaining({ "Content-Type": "application/gzip" }),
      }),
    );
  });
});

describe("validateCodeBundle handler (binary upload)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("POSTs to /validations with gzip content-type", async () => {
    mockSuccess({ errors: [], warnings: [] });
    const tool = makeEdgeworkersTools(approvedConfig).find((t) => t.name === "validateCodeBundle")!;
    await tool.handler({ bundlePath: join(approved, "bundle.tgz") });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        path: "/edgeworkers/v1/validations",
        headers: expect.objectContaining({ "Content-Type": "application/gzip" }),
      }),
    );
  });
});

describe("getReport handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("passes required query params", async () => {
    mockSuccess({ reportId: 1 });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "getReport")!;
    await tool.handler({
      reportId: 1,
      start: "2022-10-18T00:00:00Z",
      end: "2022-10-19T00:00:00Z",
      edgeWorker: "42",
      status: "success",
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/edgeworkers/v1/reports/1",
        qs: expect.objectContaining({
          start: "2022-10-18T00:00:00Z",
          end: "2022-10-19T00:00:00Z",
          edgeWorker: "42",
          status: "success",
        }),
      }),
    );
  });
});

describe("rollbackEdgeworker handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("POSTs to rollback endpoint", async () => {
    mockSuccess({ activationId: 5 });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "rollbackEdgeworker")!;
    await tool.handler({ edgeWorkerId: 42, network: "staging" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        path: "/edgeworkers/v1/ids/42/activations/rollback",
        body: expect.objectContaining({ network: "staging" }),
      }),
    );
  });
});

describe("createLoggingOverride handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("POSTs correct body including schema:v1", async () => {
    mockSuccess({ loggingId: 1 });
    const tool = makeEdgeworkersTools(testConfig).find(
      (t) => t.name === "createLoggingOverride",
    )!;
    await tool.handler({
      edgeWorkerId: 42,
      level: "DEBUG",
      network: "staging",
      timeout: "2023-10-23T16:37:32Z",
    });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({ level: "DEBUG", schema: "v1" }),
      }),
    );
  });
});

describe("compareRevisions handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("POSTs revisionId in body", async () => {
    mockSuccess({ differences: [] });
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "compareRevisions")!;
    await tool.handler({ edgeWorkerId: 42, revisionId: "5-1", compareRevisionId: "4-1" });
    expect(mockAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/edgeworkers/v1/ids/42/revisions/5-1/compare",
        body: { revisionId: "4-1" },
      }),
    );
  });
});

describe("error propagation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it("returns isError:true when EdgeGrid throws", async () => {
    mockError("network failure");
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "getEdgeworker")!;
    const result = await tool.handler({ edgeWorkerId: 1 });
    expect(result.isError).toBe(true);
    expect(getText(result)).toMatch(/network failure/);
  });
});

// ---------------------------------------------------------------------------
// waitForActivation + rate-limit handling
// ---------------------------------------------------------------------------
describe("waitForActivation handler", () => {
  type Reply =
    | { status: string; headers?: Record<string, string> }
    | { rateLimited: true; headers?: Record<string, string> };

  /** Queue sequential GET replies; the last one repeats. */
  function queueReplies(replies: Reply[]): void {
    let i = 0;
    mockSend.mockImplementation((cb: (err: unknown, res?: unknown, body?: string) => void) => {
      const r = replies[Math.min(i++, replies.length - 1)]!;
      if ("rateLimited" in r) {
        cb({
          message: "Too Many Requests",
          response: { status: 429, headers: r.headers ?? {}, data: { title: "rate limited" } },
        });
      } else {
        cb(null, { headers: r.headers ?? {} }, JSON.stringify({ activationId: 7, status: r.status }));
      }
    });
  }

  const tool = (): (typeof makeEdgeworkersTools)[0] =>
    makeEdgeworkersTools(testConfig).find((t) => t.name === "waitForActivation")!;

  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5); // zero jitter
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("returns immediately when already terminal", async () => {
    queueReplies([{ status: "COMPLETE" }]);
    const result = parseResult(await tool().handler({ edgeWorkerId: 42, activationId: 7 })) as {
      timedOut: boolean;
      attempts: number;
    };
    expect(result.timedOut).toBe(false);
    expect(result.attempts).toBe(1);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it.each(["COMPLETE", "FAILED", "CANCELLED", "CANCELED"])(
    "treats %s as terminal after a single request",
    async (status) => {
      queueReplies([{ status }]);
      const result = parseResult(await tool().handler({ edgeWorkerId: 42, activationId: 7 })) as {
        timedOut: boolean;
        attempts: number;
        activation: { status: string };
      };
      expect(result.timedOut).toBe(false);
      expect(result.attempts).toBe(1);
      expect(result.activation.status).toBe(status);
      expect(mockSend).toHaveBeenCalledTimes(1);
    },
  );

  it("backs off exponentially between polls", async () => {
    queueReplies([{ status: "PENDING" }, { status: "IN_PROGRESS" }, { status: "COMPLETE" }]);
    const p = tool().handler({ edgeWorkerId: 42, activationId: 7, timeoutSeconds: 300 });
    await vi.advanceTimersByTimeAsync(0);
    expect(mockSend).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(mockSend).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); // 5s
    expect(mockSend).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(mockSend).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1); // +10s
    expect(mockSend).toHaveBeenCalledTimes(3);
    const result = parseResult(await p) as { timedOut: boolean; attempts: number };
    expect(result).toMatchObject({ timedOut: false, attempts: 3 });
  });

  it("slows down when X-RateLimit-Remaining is low", async () => {
    queueReplies([
      { status: "PENDING", headers: { "x-ratelimit-remaining": "0" } },
      { status: "COMPLETE" },
    ]);
    const p = tool().handler({ edgeWorkerId: 42, activationId: 7, timeoutSeconds: 300 });
    await vi.advanceTimersByTimeAsync(5_000); // normal first delay would have elapsed
    expect(mockSend).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15_000); // 5s * 4 = 20s
    expect(mockSend).toHaveBeenCalledTimes(2);
    await p;
  });

  it("waits at least X-RateLimit-Next after a 429", async () => {
    queueReplies([
      { rateLimited: true, headers: { "x-ratelimit-next": "30" } },
      { status: "COMPLETE" },
    ]);
    const p = tool().handler({ edgeWorkerId: 42, activationId: 7, timeoutSeconds: 300 });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(mockSend).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(parseResult(await p)).toMatchObject({ timedOut: false });
  });

  it("returns timedOut with the latest status when the budget is exhausted", async () => {
    queueReplies([{ status: "IN_PROGRESS" }]);
    const p = tool().handler({ edgeWorkerId: 42, activationId: 7, timeoutSeconds: 8 });
    await vi.advanceTimersByTimeAsync(10_000);
    const result = parseResult(await p) as {
      timedOut: boolean;
      activation: { status: string };
    };
    expect(result.timedOut).toBe(true);
    expect(result.activation.status).toBe("IN_PROGRESS");
  });

  it("uses the remaining budget when X-RateLimit-Next exceeds it, without an extra request", async () => {
    queueReplies([{ rateLimited: true, headers: { "x-ratelimit-next": "30" } }, { status: "COMPLETE" }]);
    let settled = false;
    const p = tool()
      .handler({ edgeWorkerId: 42, activationId: 7, timeoutSeconds: 10 })
      .finally(() => {
        settled = true;
      });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false); // still waiting out the budget, not returning early
    await vi.advanceTimersByTimeAsync(1);
    const result = parseResult(await p) as { timedOut: boolean; attempts: number; retryAfterMs: number };
    expect(result.timedOut).toBe(true);
    expect(result.retryAfterMs).toBe(20_000); // 30s hint - 10s already waited
    expect(mockSend).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it("surfaces non-rate-limit errors", async () => {
    mockError("boom");
    const result = await tool().handler({ edgeWorkerId: 42, activationId: 7 });
    expect(result.isError).toBe(true);
    expect(getText(result)).toContain("boom");
  });
});

describe("edgegridRequest rate-limit retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const rateLimitedThenOk = (): void => {
    let n = 0;
    mockSend.mockImplementation((cb: (err: unknown, res?: unknown, body?: string) => void) => {
      if (n++ === 0) {
        cb({
          message: "429",
          response: { status: 429, headers: { "x-ratelimit-next": "2" }, data: "slow down" },
        });
      } else {
        cb(null, { headers: {} }, JSON.stringify({ ok: true }));
      }
    });
  };

  it("retries a GET after 429", async () => {
    rateLimitedThenOk();
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "getActivation")!;
    const p = tool.handler({ edgeWorkerId: 1, activationId: 2 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(parseResult(await p)).toEqual({ ok: true });
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it("gives up after the retry budget and propagates RateLimitError", async () => {
    mockSend.mockImplementation((cb: (err: unknown) => void) => {
      cb({
        message: "429",
        response: { status: 429, headers: { "x-ratelimit-next": "1" }, data: "slow down" },
      });
    });
    const p = edgegridRequestWithMeta(testConfig, "GET", "/edgeworkers/v1/ids/1/activations/2");
    const assertion = expect(p).rejects.toBeInstanceOf(RateLimitError);
    await vi.advanceTimersByTimeAsync(60_000);
    await assertion;
    expect(mockSend).toHaveBeenCalledTimes(3); // initial + 2 retries
  });

  it("never waits less than X-RateLimit-Next, even with negative jitter", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0); // -20% jitter: backoff 1000ms -> 800ms
    let n = 0;
    mockSend.mockImplementation((cb: (err: unknown, res?: unknown, body?: string) => void) => {
      if (n++ === 0) {
        cb({
          message: "429",
          response: { status: 429, headers: { "x-ratelimit-next": "1" }, data: "slow down" },
        });
      } else {
        cb(null, { headers: {} }, JSON.stringify({ ok: true }));
      }
    });
    const p = edgegridRequestWithMeta(testConfig, "GET", "/x");
    await vi.advanceTimersByTimeAsync(999);
    expect(mockSend).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mockSend).toHaveBeenCalledTimes(2);
    await p;
    vi.restoreAllMocks();
  });

  it("does not retry a POST after 429", async () => {
    rateLimitedThenOk();
    const tool = makeEdgeworkersTools(testConfig).find((t) => t.name === "activateEdgeworker")!;
    const result = await tool.handler({ edgeWorkerId: 1, network: "staging", version: "1.0" });
    expect(result.isError).toBe(true);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });
});
