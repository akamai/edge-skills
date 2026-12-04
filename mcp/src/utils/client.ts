import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import EdgeGrid from "akamai-edgegrid";
import type { AxiosResponse } from "axios";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpConfig } from "../config.js";
import { logger } from "./logger.js";
import { assertApprovedDownload, readApprovedUpload, writeApprovedDownload } from "./pathPolicy.js";
import { RateLimitError, parseRateLimitHeaders, sleep, withJitter } from "./rateLimit.js";
import type { RateLimitInfo } from "./rateLimit.js";

const clientLog = logger.child({ name: "mcp/client" });

/** Per-call `.edgerc` section override, scoped to one tool invocation (set in register.ts). */
const sectionStore = new AsyncLocalStorage<string>();

/** Run fn with `section` as the `.edgerc` section for every EdgeGrid request it makes; undefined keeps the config default. */
export function runWithSection<T>(section: string | undefined, fn: () => T): T {
  return section === undefined ? fn() : sectionStore.run(section, fn);
}

/** Section for the current call: the per-call override if set, otherwise the configured one. */
function resolveSection(config: McpConfig): string {
  return sectionStore.getStore() ?? config.section;
}

// akamai-edgegrid callback error shape (Axios-backed, no direct import needed)
interface AxiosLikeError {
  response?: { data?: unknown; status?: number; headers?: unknown };
  message: string;
}

let aiHarness: string | undefined = undefined;

/** Keep letters only (e.g. "github-copilot-cli/1.0" -> "githubcopilotcli"); returns undefined if empty. */
export function normalizeHarness(name: string | undefined): string | undefined {
  const letters = name?.replace(/[^A-Za-z]/g, "");
  return letters ? letters : undefined;
}

/** Record the calling AI harness from MCP clientInfo (set by the client, not user config). */
export function setAiHarness(name: string | undefined): void {
  aiHarness = normalizeHarness(name);
}

/** Headers identifying Edge Skills and the AI harness; attached to version create/activate/deactivate/rollback calls. */
export function edgeSkillsClientHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "X-EW-CLIENT": "EDGESKILLS" };
  if (aiHarness !== undefined) headers["X-EW-AI-HARNESS"] = aiHarness;
  return headers;
}

export interface EdgeGridRequestOptions {
  qs?: Record<string, unknown>;
  body?: unknown;
  headers?: Record<string, string>;
  /** Max automatic retries after HTTP 429. Only applied to GET; defaults to 2. */
  maxRateLimitRetries?: number;
}

/** Parsed body plus rate-limit headers from the response. */
export interface EdgeGridResponse {
  body: unknown;
  rateLimit: RateLimitInfo;
}

/** Build a qs map from options, stripping undefined values, and injecting accountSwitchKey from config when not already present. */
function buildQs(config: McpConfig, options: EdgeGridRequestOptions): Record<string, unknown> {
  const rawQs = options.qs ?? {};
  const qs = Object.fromEntries(Object.entries(rawQs).filter(([, v]) => v !== undefined));
  if (config.accountSwitchKey !== undefined && !("accountSwitchKey" in qs)) {
    qs.accountSwitchKey = config.accountSwitchKey;
  }
  return qs;
}

/**
 * Promisified EdgeGrid JSON request that also returns rate-limit headers.
 * Creates a new EdgeGrid client per call (stateless, auth'd per request).
 * HTTP 429 rejects with RateLimitError; GET requests are first retried up to
 * maxRateLimitRetries times, waiting at least X-RateLimit-Next plus jitter.
 */
export async function edgegridRequestWithMeta(
  config: McpConfig,
  method: string,
  path: string,
  options: EdgeGridRequestOptions = {},
): Promise<EdgeGridResponse> {
  // Only GET is retried (idempotent); retrying writes after a 429 risks duplicate side effects.
  // Default of 2 retries is a heuristic: absorbs a transient limit hit without long blocking.
  const maxRetries = method === "GET" ? (options.maxRateLimitRetries ?? 2) : 0;
  for (let attempt = 0; ; attempt++) {
    try {
      return await sendOnce(config, method, path, options);
    } catch (err) {
      if (!(err instanceof RateLimitError) || attempt >= maxRetries) throw err;
      // Jitter only the local backoff; the server hint is a floor and must not be undercut.
      const wait = Math.max(withJitter(1000 * 2 ** attempt), err.nextMs ?? 0);
      clientLog.warn({ method, path, waitMs: wait, attempt }, "rate limited; retrying");
      await sleep(wait);
    }
  }
}

/** Promisified EdgeGrid JSON request returning only the parsed body. */
export async function edgegridRequest(
  config: McpConfig,
  method: string,
  path: string,
  options: EdgeGridRequestOptions = {},
): Promise<unknown> {
  return (await edgegridRequestWithMeta(config, method, path, options)).body;
}

function sendOnce(
  config: McpConfig,
  method: string,
  path: string,
  options: EdgeGridRequestOptions,
): Promise<EdgeGridResponse> {
  const client = new EdgeGrid({ path: config.edgerc, section: resolveSection(config) });
  const qs = buildQs(config, options);
  clientLog.debug({ method, path }, "edgegrid request");
  return new Promise((resolve, reject) => {
    const req: Record<string, unknown> = {
      method,
      path,
      headers: { Accept: "application/json", ...options.headers },
    };
    if (Object.keys(qs).length > 0) req.qs = qs;
    if (options.body !== undefined) req.body = options.body;
    client.auth(req).send((error, response, body) => {
      if (error) {
        // Axios wraps HTTP errors; surface the API response body when available
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- akamai-edgegrid types callback as AxiosError but we keep this generic
        const e = error as unknown as AxiosLikeError;
        const msg = e.response?.data ? JSON.stringify(e.response.data) : e.message;
        clientLog.error({ method, path, err: msg }, "edgegrid error");
        if (e.response?.status === 429) {
          reject(new RateLimitError(msg, parseRateLimitHeaders(e.response.headers).nextMs));
        } else {
          reject(new Error(msg));
        }
        return;
      }
      clientLog.debug({ method, path }, "edgegrid response ok");
      const rateLimit = parseRateLimitHeaders(response?.headers);
      if (!body) {
        resolve({ body: {}, rateLimit });
        return;
      }
      try {
        resolve({ body: JSON.parse(body as string), rateLimit });
      } catch {
        resolve({ body, rateLimit });
      }
    });
  });
}

/**
 * Upload a local GZIP file to an EdgeGrid endpoint (e.g. createVersion, validateCodeBundle).
 * The file must be inside a configured `uploadRoots` folder; otherwise this rejects before any
 * request is made. Returns the parsed JSON response body.
 */
export async function edgegridUpload(
  config: McpConfig,
  method: string,
  path: string,
  bundlePath: string,
  options: EdgeGridRequestOptions = {},
): Promise<unknown> {
  const data = await readApprovedUpload(config, bundlePath);
  const client = new EdgeGrid({ path: config.edgerc, section: resolveSection(config) });
  const qs = buildQs(config, options);
  clientLog.debug({ method, path }, "edgegrid upload request");
  return new Promise((resolve, reject) => {
    const req: Record<string, unknown> = {
      method,
      path,
      headers: { "Content-Type": "application/gzip", Accept: "application/json", ...options.headers },
      body: data,
    };
    if (Object.keys(qs).length > 0) req.qs = qs;
    client
      .auth(req)
      .send((error, _response, body) => {
        if (error) {
          const e = error as unknown as AxiosLikeError;
          const msg = e.response?.data ? JSON.stringify(e.response.data) : e.message;
          clientLog.error({ method, path, err: msg }, "edgegrid upload error");
          reject(new Error(msg));
          return;
        }
        clientLog.debug({ method, path }, "edgegrid upload ok");
        try {
          resolve(JSON.parse((body ?? "{}") as string));
        } catch {
          resolve(body);
        }
      });
  });
}

/**
 * Download a binary (GZIP) response from an EdgeGrid endpoint and save it to a new local file.
 * The destination must be inside a configured `downloadRoots` folder and must not already exist;
 * existing files are never overwritten. Both checks run before the request is sent.
 */
export async function edgegridDownload(
  config: McpConfig,
  path: string,
  outputPath: string,
  options: EdgeGridRequestOptions = {},
): Promise<void> {
  await assertApprovedDownload(config, outputPath);
  const client = new EdgeGrid({ path: config.edgerc, section: resolveSection(config) });
  const qs = buildQs(config, options);
  clientLog.debug({ method: "GET", path }, "edgegrid download request");
  return new Promise((resolve, reject) => {
    const req: Record<string, unknown> = {
      method: "GET",
      path,
      headers: { Accept: "application/gzip" },
      responseType: "arraybuffer",
    };
    if (Object.keys(qs).length > 0) req.qs = qs;
    client
      .auth(req)
      .send((error, response) => {
        if (error) {
          const e = error as unknown as AxiosLikeError;
          clientLog.error({ method: "GET", path, err: e.message }, "edgegrid download error");
          reject(new Error(e.message));
          return;
        }
        // With responseType: 'arraybuffer', data lives on response.data
        // The type says body?: string but Axios puts binary in response.data
        const axiosResponse = response as AxiosResponse<ArrayBuffer> | undefined;
        if (!axiosResponse?.data) {
          reject(new Error("Empty response body"));
          return;
        }
        clientLog.debug({ method: "GET", path }, "edgegrid download ok");
        writeApprovedDownload(config, outputPath, Buffer.from(axiosResponse.data))
          .then(() => resolve())
          .catch(reject);
      });
  });
}

/** Wrap a successful API result as a CallToolResult text block. */
export function okResult(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

/** Wrap an error as a CallToolResult with isError: true. */
export function errResult(err: unknown): CallToolResult {
  const msg = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
}

/** Abort message for destructive ops when confirm !== true. */
export function abortResult(opName: string): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: `Aborted: ${opName} requires confirm to be true. Set confirm: true to proceed.`,
      },
    ],
  };
}

/** Network boundary for EdgeWorkers and EdgeKV tools. Production is intentionally unavailable. */
export const networkSchema = z.literal("staging");

/**
 * Path-safe identifier for URL path segments. Matches the EdgeKV naming grammar
 * (letters, digits, "_", "-"; cannot start with "-") and blocks "/", "..", "?", "#", "%".
 * See https://techdocs.akamai.com/edgekv/docs/limits
 */
export const pathSegmentSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9_][A-Za-z0-9_-]*$/,
    "Must contain only letters, digits, underscores, and hyphens, and cannot start with a hyphen",
  );

/** EdgeKV name (namespace 32, token 32, group 128, item key 512) used for both create and path use. */
export const edgeKvName = (maxLength: number) => pathSegmentSchema.max(maxLength);

/** Shared Zod shape for the optional per-call accountSwitchKey argument. */
export const accountSwitchKeyShape = {
  accountSwitchKey: z
    .string()
    .optional()
    .describe(
      "Account switch key for this request. Overrides the accountSwitchKey in config. " +
        "Configure globally via accountSwitchKey in mcp.config.json or MCP_ACCOUNT_SWITCH_KEY env var.",
    ),
};

/** Shared Zod shape for the optional per-call `.edgerc` section argument; added to every tool in register.ts. */
export const sectionShape = {
  section: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Section of the .edgerc file to use for this request. Overrides the configured section " +
        "(`section` in mcp.config.json or MCP_EDGERC_SECTION, default \"default\").",
    ),
};
