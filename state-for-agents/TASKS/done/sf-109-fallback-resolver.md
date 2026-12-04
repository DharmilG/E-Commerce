# sf-109 — fallback resolver

Status: done (2026-12-01). `lib/resilience/withFallback.ts` owns the branch in
exactly one place so no page re-decides what an outage means: `ok` returns the
real data, a real `404` stays a `404` (a shopper who asked for one product must
never be shown a substitute), and `unavailable`/`>=500` returns the caller's
fallback flagged `fallback: true`. Writes never fall back, so `allowFallback`
defaults to `false` and is opt-in per call. `isFallbackResult` is the one
predicate a caller uses.

Rejected: per-call `try/catch` fallbacks. Reason: the 404-vs-outage distinction
is a decision, and a decision written at each call site drifts.

Verification: `test/lib/resilience/withFallback.test.ts` (5 cases) covering the
three branches plus both write guards. 263 files / 1738 tests, tsc and build
green.