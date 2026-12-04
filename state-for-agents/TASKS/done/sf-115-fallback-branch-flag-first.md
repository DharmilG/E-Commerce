# sf-115 — listing fallback branches on the flag, not on failure

Status: done (2026-12-01). Found during the self-verification pass on sf-112,
which had fixed only the products read.

`lib/resilience/withFallback.ts` answers an outage with
`{ ok: true, data: fallback, fallback: true }` — a substituted read is a
**success**. So any branch written `if (!result.ok) { if (isFallbackResult(result)) ... }`
is unreachable by construction, and the loader had three of them.

The category and brand branches were worse than dead: a slug the offline
showcase does not carry answers `{ ok: true, data: null }`, the `!ok` guard was
skipped, and `category.data.id` dereferenced null. `/products?category=home-living`
therefore crashed and React "switched to client rendering" to recover — verified
against a running dev server with catalog-svc stopped, before the fix.

All three reads now test the flag first. A demo category or brand the showcase
does not carry is a 404, which is the rule the PDP already follows; the offline
listing also applies the shopper's filter to the showcase rows (Apparel shows
the four apparel rows, not all seven) and titles itself accordingly. The dead
`page.fallback` spread at the end of the live path was deleted with it.

Rejected alternative: keeping failure-first order and adding a null check. It
would stop the crash and leave the fallback branch dead for every other
substituted read — the exact bug, one layer quieter.

Verification: `test/lib/catalog/fallback-wiring.test.ts` grew from 2 to 7 cases
(known category, unknown category, unknown brand, known brand, genuine outage
that no showcase can answer). 263 files / 1743 tests, `tsc --noEmit`,
`next build --webpack` green; browser pass over `/products`, `?category=apparel`,
`?category=home-living`, `?brand=next7-studio`, `?brand=unknown-brand`, a PDP and
a 404 with catalog/cart/order stopped.