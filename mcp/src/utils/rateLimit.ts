/** Per-account GET budget (requests/minute) documented by the Akamai API team. */
export const ACCOUNT_GET_LIMIT_PER_MINUTE = 250;

/**
 * Upper bound for a parsed X-RateLimit-Next. Node clamps setTimeout delays above 2^31-1 ms to ~1 ms,
 * so an oversized or far-future hint would make sleep() return immediately and retry too early.
 * 5 minutes is a heuristic: far above realistic values (seconds) and well below the timer limit.
 */
export const MAX_NEXT_MS = 5 * 60_000;

/** Rate-limit state parsed from EdgeGrid response headers. */
export interface RateLimitInfo {
  /** X-RateLimit-Remaining: requests left in the current bucket. */
  remaining?: number;
  /** X-RateLimit-Next: milliseconds to wait before retrying (an estimate for the shared system limit). */
  nextMs?: number;
}

/** Thrown for HTTP 429 so callers can honour the server-provided wait. */
export class RateLimitError extends Error {
  readonly nextMs: number | undefined;
  constructor(message: string, nextMs?: number) {
    super(message);
    this.name = "RateLimitError";
    this.nextMs = nextMs;
  }
}

function headerValue(headers: unknown, name: string): string | undefined {
  if (typeof headers !== "object" || headers === null) return undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name && value !== undefined && value !== null) return String(value);
  }
  return undefined;
}

/**
 * Parse X-RateLimit-Remaining / X-RateLimit-Next. X-RateLimit-Next is treated as an
 * RFC 3339 timestamp when it is not numeric, otherwise as seconds; both become a millisecond delay.
 */
export function parseRateLimitHeaders(headers: unknown, now: number = Date.now()): RateLimitInfo {
  const info: RateLimitInfo = {};
  const remaining = Number(headerValue(headers, "x-ratelimit-remaining"));
  if (headerValue(headers, "x-ratelimit-remaining") !== undefined && Number.isFinite(remaining)) {
    info.remaining = remaining;
  }
  const next = headerValue(headers, "x-ratelimit-next");
  if (next !== undefined) {
    const asNumber = Number(next);
    if (Number.isFinite(asNumber)) {
      info.nextMs = Math.min(MAX_NEXT_MS, Math.max(0, asNumber * 1000));
    } else {
      const ts = Date.parse(next);
      if (!Number.isNaN(ts)) info.nextMs = Math.min(MAX_NEXT_MS, Math.max(0, ts - now));
    }
  }
  return info;
}

/** Add ±fraction random jitter to a delay. `random` is injectable for tests. */
export function withJitter(ms: number, fraction = 0.2, random: () => number = Math.random): number {
  return Math.max(0, Math.round(ms * (1 + (random() * 2 - 1) * fraction)));
}

export interface PollDelayOptions {
  /** Zero-based poll attempt number. */
  attempt: number;
  baseMs: number;
  maxMs: number;
  rateLimit?: RateLimitInfo;
  /** Remaining below this fraction of the account limit stretches the delay. */
  lowRemaining?: number;
  random?: () => number;
}

/**
 * Next delay between polls: exponential backoff capped at maxMs, stretched when the account
 * bucket is low, never shorter than a server-provided X-RateLimit-Next, plus jitter.
 */
export function nextPollDelayMs(opts: PollDelayOptions): number {
  const { attempt, baseMs, maxMs, rateLimit, random } = opts;
  // Heuristic: start backing off once less than 20% of the per-minute budget is left,
  // leaving headroom for other concurrent callers on the same account.
  const lowRemaining = opts.lowRemaining ?? ACCOUNT_GET_LIMIT_PER_MINUTE * 0.2;
  let delay = Math.min(maxMs, baseMs * 2 ** attempt);
  if (rateLimit?.remaining !== undefined && rateLimit.remaining < lowRemaining) {
    // Scale linearly: the emptier the bucket, the longer (up to 4x) we wait.
    // 4x (1 + 3 * pressure) is a heuristic: enough to let the bucket refill noticeably
    // without making a single wait call unresponsive; maxMs * 4 bounds the absolute delay.
    const pressure = 1 - Math.max(0, rateLimit.remaining) / lowRemaining;
    delay = Math.min(maxMs * 4, delay * (1 + 3 * pressure));
  }
  // ±20% jitter so concurrent waiters don't poll in lockstep. Applied before the server hint
  // so negative jitter can never push the wait below X-RateLimit-Next.
  const jittered = withJitter(delay, 0.2, random);
  return rateLimit?.nextMs !== undefined ? Math.max(jittered, rateLimit.nextMs) : jittered;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
