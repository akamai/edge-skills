import { describe, it, expect } from "vitest";
import { MAX_NEXT_MS, parseRateLimitHeaders, nextPollDelayMs, withJitter } from "../utils/rateLimit.js";

describe("parseRateLimitHeaders", () => {
  it("parses remaining and numeric next (seconds), case-insensitively", () => {
    expect(parseRateLimitHeaders({ "X-RateLimit-Remaining": "12", "X-RateLimit-Next": "3" })).toEqual({
      remaining: 12,
      nextMs: 3000,
    });
  });
  it("parses a timestamp next relative to now", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(parseRateLimitHeaders({ "x-ratelimit-next": "2026-01-01T00:00:07Z" }, now).nextMs).toBe(7000);
  });
  it("caps oversized X-RateLimit-Next (numeric and timestamp) below the setTimeout limit", () => {
    expect(parseRateLimitHeaders({ "x-ratelimit-next": "999999999" }).nextMs).toBe(MAX_NEXT_MS);
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(parseRateLimitHeaders({ "x-ratelimit-next": "2030-01-01T00:00:00Z" }, now).nextMs).toBe(MAX_NEXT_MS);
  });
  it("ignores missing or invalid headers", () => {
    expect(parseRateLimitHeaders(undefined)).toEqual({});
    expect(parseRateLimitHeaders({ "x-ratelimit-remaining": "abc" })).toEqual({});
  });
});

describe("nextPollDelayMs", () => {
  const mid = (): number => 0.5;
  it("doubles up to the cap", () => {
    const d = (attempt: number): number => nextPollDelayMs({ attempt, baseMs: 5000, maxMs: 60000, random: mid });
    expect([d(0), d(1), d(2), d(5)]).toEqual([5000, 10000, 20000, 60000]);
  });
  it("never goes below X-RateLimit-Next", () => {
    expect(
      nextPollDelayMs({ attempt: 0, baseMs: 5000, maxMs: 60000, rateLimit: { nextMs: 30000 }, random: mid }),
    ).toBe(30000);
  });
  it("keeps X-RateLimit-Next as a floor under maximum negative jitter", () => {
    // backoff 10000ms with -20% jitter = 8000ms, which is below the 9000ms server hint
    expect(
      nextPollDelayMs({ attempt: 0, baseMs: 10000, maxMs: 60000, rateLimit: { nextMs: 9000 }, random: () => 0 }),
    ).toBe(9000);
  });
  it("applies bounded jitter", () => {
    expect(withJitter(1000, 0.2, () => 0)).toBe(800);
    expect(withJitter(1000, 0.2, () => 1)).toBe(1200);
  });
});
