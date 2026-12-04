/**
 * Adversarial tests for the fallback resolver. The cases that matter are the
 * ones a screenshot cannot catch: a 404 silently becoming a demo product, or a
 * write silently becoming an empty success.
 */
import { describe, expect, it } from "vitest";
import { withFallback } from "@/lib/resilience/withFallback";
import { failure } from "@/lib/http/result";

const ok = <T,>(data: T) => ({ ok: true as const, data });
const unavailable = failure(0, "NETWORK_ERROR", "unreachable");
const serverDown = failure(503, "SERVICE_DOWN", "boom");
const missing = failure(404, "NOT_FOUND", "nope");
const badRequest = failure(400, "INVALID", "bad");

describe("withFallback", () => {
  it("passes a real result through untouched", () => {
    const result = withFallback({ result: ok({ a: 1 }), fallback: { a: 9 } });
    expect(result.ok).toBe(true);
    // The fallback marker must not appear on a live result, or a caller could not
    // tell real data from substituted data.
    expect(result.ok && "fallback" in result).toBe(false);
  });

  it("keeps a genuine 404 as an answer, never a substitute", () => {
    const result = withFallback({ result: missing, fallback: { a: 9 } });
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.kind).toBe("not-found");
  });

  it("falls back on network failure and 5xx, flagging the result", () => {
    for (const down of [unavailable, serverDown]) {
      const result = withFallback({ result: down, fallback: { a: 9 } });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data).toEqual({ a: 9 });
        expect(result.fallback).toBe(true);
      }
    }
  });

  it("does not fall back on a 400 or a 409 — those are the caller's bug", () => {
    expect(withFallback({ result: badRequest, fallback: 1 }).ok).toBe(false);
    expect(withFallback({ result: failure(409, "CONFLICT", "taken"), fallback: 1 }).ok).toBe(false);
  });

  it("never falls back for a write, even when a fallback is offered", () => {
    for (const down of [unavailable, serverDown, 404].map((s) =>
      typeof s === "number" ? failure(s, "X", "y") : s,
    )) {
      const result = withFallback({ result: down, fallback: 1, allowFallback: false });
      expect(result.ok).toBe(false);
    }
  });
});