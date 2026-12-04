import { z } from "zod";
import type { ToolDefinition, ToolSet } from "../types.js";
import type { McpConfig } from "../../config.js";
import {
  edgegridRequest,
  edgegridRequestWithMeta,
  okResult,
  errResult,
  abortResult,
  networkSchema,
  accountSwitchKeyShape,
  edgeSkillsClientHeaders,
} from "../../utils/client.js";
import { RateLimitError, nextPollDelayMs, sleep } from "../../utils/rateLimit.js";
import type { RateLimitInfo } from "../../utils/rateLimit.js";

const listSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  version: z.string().optional().describe("Filter activations by version"),
  network: networkSchema.default("staging").describe("Filter by network: staging only"),
  ...accountSwitchKeyShape,
});

function listActivations(config: McpConfig): ToolDefinition {
  return {
    name: "listActivations",
    description:
      "List activations for an EdgeWorker, optionally filtered by version or network.",
    inputSchema: listSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = listSchema.parse(input);
        const qs: Record<string, unknown> = {};
        if (parsed.version !== undefined) qs.version = parsed.version;
        qs.network = parsed.network;
        if (parsed.accountSwitchKey !== undefined) qs.accountSwitchKey = parsed.accountSwitchKey;
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}/activations`,
          { qs },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const getSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  activationId: z.number().describe("The activation ID"),
  ...accountSwitchKeyShape,
});

function getActivation(config: McpConfig): ToolDefinition {
  return {
    name: "getActivation",
    description:
      "Get details for a specific activation of an EdgeWorker (single check). To wait for completion use waitForActivation instead of polling this.",
    inputSchema: getSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, activationId, accountSwitchKey } = getSchema.parse(input);
        const result = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/activations/${activationId}`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

// Activation end states: no further transitions occur once reached, so polling can stop.
// Both spellings of cancelled are accepted defensively; PENDING/IN_PROGRESS etc. keep polling.
const TERMINAL_STATUSES = new Set(["COMPLETE", "FAILED", "CANCELLED", "CANCELED"]);
// Heuristic values (not from an Akamai spec). Activations take minutes, so there is no value in
// polling faster than 5s; starting there keeps one wait call to a handful of GETs, far below the
// ~250 GETs/min per-account budget shared with other tools.
const POLL_BASE_MS = 5_000;
// Base backoff ceiling: plain exponential backoff stops growing at 60s, so a slow activation is
// normally re-checked about once a minute. Delays can exceed this: nextPollDelayMs stretches them
// up to 4x (240s) when the account's remaining budget is low, and a server X-RateLimit-Next hint
// can lengthen them further (capped in parseRateLimitHeaders).
const POLL_MAX_MS = 60_000;

const waitSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  activationId: z.number().describe("The activation ID to wait on"),
  timeoutSeconds: z
    .number()
    .min(1)
    .max(300)
    .optional()
    .describe(
      "Maximum seconds to wait in this call (default 45, max 300). If the activation is still " +
        "in progress when time runs out, the latest status is returned with timedOut: true and retryAfterMs; wait retryAfterMs, then call again to keep waiting.",
    ),
  ...accountSwitchKeyShape,
});

function waitForActivation(config: McpConfig): ToolDefinition {
  return {
    name: "waitForActivation",
    description:
      "Wait for an EdgeWorker activation to reach a terminal status (COMPLETE, FAILED, CANCELLED). " +
      "Polls getActivation with exponential backoff and jitter, slows down when the API rate-limit " +
      "budget is low, and honours X-RateLimit-Next on HTTP 429. Prefer this over calling getActivation in a loop. " +
      "Returns the latest activation plus timedOut, attempts and elapsedSeconds. When timedOut is true it also " +
      "returns retryAfterMs: wait at least that long before calling again, or the next poll may hit another 429.",
    inputSchema: waitSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, activationId, timeoutSeconds, accountSwitchKey } =
          waitSchema.parse(input);
        // Default 45s keeps a single tool call short enough to avoid client/tool-call timeouts;
        // the caller re-invokes on timedOut: true to keep waiting (schema caps a call at 300s).
        const deadline = Date.now() + (timeoutSeconds ?? 45) * 1000;
        const started = Date.now();
        let attempt = 0;
        let rateLimit: RateLimitInfo | undefined;
        let latest: unknown;
        for (;;) {
          let waitHint: RateLimitInfo | undefined = rateLimit;
          try {
            // maxRateLimitRetries: 0 — this loop owns the 429 backoff so it can respect the deadline.
            const res = await edgegridRequestWithMeta(
              config,
              "GET",
              `/edgeworkers/v1/ids/${edgeWorkerId}/activations/${activationId}`,
              { qs: { accountSwitchKey }, maxRateLimitRetries: 0 },
            );
            latest = res.body;
            rateLimit = res.rateLimit;
            waitHint = rateLimit;
            const status = (latest as { status?: unknown } | null)?.status;
            if (typeof status === "string" && TERMINAL_STATUSES.has(status.toUpperCase())) {
              return okResult({
                activation: latest,
                timedOut: false,
                attempts: attempt + 1,
                elapsedSeconds: Math.round((Date.now() - started) / 1000),
              });
            }
          } catch (err) {
            if (!(err instanceof RateLimitError)) throw err;
            waitHint = { nextMs: err.nextMs ?? POLL_BASE_MS, remaining: 0 };
          }
          const delay = nextPollDelayMs({
            attempt,
            baseMs: POLL_BASE_MS,
            maxMs: POLL_MAX_MS,
            ...(waitHint !== undefined ? { rateLimit: waitHint } : {}),
          });
          attempt++;
          const remainingMs = deadline - Date.now();
          if (delay >= remainingMs) {
            // The next poll would land past the deadline: spend the rest of the budget waiting
            // (not returning early) so a caller that re-invokes on timedOut doesn't poll sooner
            // than the backoff / X-RateLimit-Next allows.
            await sleep(Math.max(0, remainingMs));
            return okResult({
              activation: latest ?? null,
              timedOut: true,
              attempts: attempt,
              elapsedSeconds: Math.round((Date.now() - started) / 1000),
              // Wait the caller still owes before the next poll is allowed (backoff / X-RateLimit-Next).
              retryAfterMs: Math.max(0, delay - remainingMs),
              ...(rateLimit?.remaining !== undefined ? { rateLimitRemaining: rateLimit.remaining } : {}),
            });
          }
          await sleep(delay);
        }
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const activateSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID to activate"),
  network: networkSchema.describe("Network to activate on: staging only"),
  version: z.string().describe("The version to activate"),
  note: z
    .string()
    .optional()
    .describe(
      "Optional note about this activation; omit or use 'Activate version <version> of <name>'. Must obey the note constraints at https://techdocs.akamai.com/edgeworkers/reference/post-activations",
    ),
  ...accountSwitchKeyShape,
});

function activateEdgeworker(config: McpConfig): ToolDefinition {
  return {
    name: "activateEdgeworker",
    description: "Activate a specific version of an EdgeWorker on STAGING (production is not supported).",
    inputSchema: activateSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = activateSchema.parse(input);
        const body: Record<string, unknown> = {
          network: parsed.network,
          version: parsed.version,
        };
        if (parsed.note !== undefined) body.note = parsed.note;
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}/activations`,
          {
            body,
            qs: { accountSwitchKey: parsed.accountSwitchKey },
            headers: edgeSkillsClientHeaders(),
          },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const cancelSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID"),
  activationId: z.number().describe("The activation ID to cancel"),
  confirm: z
    .boolean()
    .describe(
      "Must be true to confirm cancellation of this activation. Set to true to proceed.",
    ),
  ...accountSwitchKeyShape,
});

function cancelActivation(config: McpConfig): ToolDefinition {
  return {
    name: "cancelActivation",
    description:
      "Cancel a pending activation for an EdgeWorker. Only works on activations in PENDING or IN_PROGRESS status. Requires confirm: true.",
    inputSchema: cancelSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const { edgeWorkerId, activationId, confirm, accountSwitchKey } = cancelSchema.parse(input);
        if (!confirm) return abortResult("cancelActivation");
        const activation = await edgegridRequest(
          config,
          "GET",
          `/edgeworkers/v1/ids/${edgeWorkerId}/activations/${activationId}`,
          { qs: { accountSwitchKey } },
        );
        const network =
          typeof activation === "object" && activation !== null && "network" in activation &&
          typeof activation.network === "string"
            ? activation.network
            : undefined;
        if (network?.toUpperCase() !== "STAGING") {
          return errResult(
            new Error(
              `Refusing to cancel activation ${activationId}: only activations confirmed on staging can be cancelled.`,
            ),
          );
        }
        const result = await edgegridRequest(
          config,
          "DELETE",
          `/edgeworkers/v1/ids/${edgeWorkerId}/activations/${activationId}`,
          { qs: { accountSwitchKey } },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

const rollbackSchema = z.object({
  edgeWorkerId: z.number().describe("The EdgeWorker ID to roll back"),
  network: networkSchema.describe("Network to roll back on: staging only"),
  note: z
    .string()
    .optional()
    .describe(
      "Optional note about this rollback; omit or use 'Roll back to version <version> of <name>'. Must obey the note constraints at https://techdocs.akamai.com/edgeworkers/reference/post-activations",
    ),
  ...accountSwitchKeyShape,
});

function rollbackEdgeworker(config: McpConfig): ToolDefinition {
  return {
    name: "rollbackEdgeworker",
    description:
      "Roll back an EdgeWorker to its previously active version on the specified network.",
    inputSchema: rollbackSchema.shape,
    handler: async (input: unknown): Promise<ReturnType<typeof okResult>> => {
      try {
        const parsed = rollbackSchema.parse(input);
        const body: Record<string, unknown> = { network: parsed.network };
        if (parsed.note !== undefined) body.note = parsed.note;
        const result = await edgegridRequest(
          config,
          "POST",
          `/edgeworkers/v1/ids/${parsed.edgeWorkerId}/activations/rollback`,
          {
            body,
            qs: { accountSwitchKey: parsed.accountSwitchKey },
            headers: edgeSkillsClientHeaders(),
          },
        );
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  };
}

export const Activations: ToolSet = {
  all: (config) => [
    listActivations(config),
    getActivation(config),
    waitForActivation(config),
    activateEdgeworker(config),
    cancelActivation(config),
    rollbackEdgeworker(config),
  ],
};
