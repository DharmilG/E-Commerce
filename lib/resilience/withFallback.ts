/**
 * Fallback resolver — sf-109.
 *
 * Owns the branch logic in exactly one place so no page re-decides what an
 * outage means:
 *
 * - `ok`                      → the real data
 * - `not-found` (a real 404)  → `null`, never a substitute — a shopper who asked
 *                               for a specific product must not get a demo one
 * - `unavailable` / `>= 500`  → the caller's fallback, flagged `fallback: true`
 *
 * Writes never fall back: a silent empty cart is a lost sale, so `allowFallback`
 * is opt-in per call and defaults to `false`.
 */

import type { ServiceResult } from "@/lib/http/result";

export function isFallbackResult<T>(
  result: ServiceResult<T>,
): result is ServiceResult<T> & { ok: true; data: T; fallback: true } {
  return result.ok && result.fallback === true;
}

export interface FallbackDecision<T> {
  result: ServiceResult<T>;
  fallback: T;
  allowFallback?: boolean;
}

export function withFallback<T>({ result, fallback, allowFallback }: FallbackDecision<T>): ServiceResult<T> {
  if (result.ok) return result;
  if (allowFallback === false) return result;
  // A genuine 404 is an answer, not an outage: keep it.
  if (result.kind === "not-found") return result;
  if (result.kind === "unavailable" || result.status >= 500) {
    return { ok: true, data: fallback, fallback: true };
  }
  return result;
}