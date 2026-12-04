# sf-108 — service health probe

Status: done (2026-12-01). `lib/services/health.ts` probes `/health/ready` on a
service at its client root, never in a page: `up` short-circuits the read,
`down` and `unknown` (unreachable/probing budget exceeded) both mean degraded.
The probe result is memoised for 5s inside a React `cache`, so one render that
makes five catalog reads costs one probe, and `resetServiceHealth()` clears that
memo for tests. `unknown` never means "healthy" — an unknown service is the case
the fallback exists for.

Verification: `test/lib/services/health.test.ts` (3 cases) — a 200 read is `up`,
a 503 read is `down`, and the memo is per-render rather than per-call. Full
storefront suite 263 files / 1738 tests, `tsc --noEmit`, `next build --webpack`
all green.