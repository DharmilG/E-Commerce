# Load and browser suites (tst-003)

The event-flow harness (tst-001) is a different gate: it drives a real checkout
and asserts every downstream effect. See [E2E-HARNESS.md](E2E-HARNESS.md) and
`pnpm e2e:flow`. Its failure-injection companion is
[FAILURE-INJECTION.md](FAILURE-INJECTION.md) (`pnpm e2e:faults`).

Both suites are written but **require a live stack**. They are deliberately not
part of `pnpm test:local` and not enabled in CI by default: booting Kafka,
Postgres, Mongo, LocalStack and all services for every run is exactly what
`9.Testing.md §7` rejects.

```powershell
# Bring the platform up first: pnpm up, pnpm topics:provision, pnpm seed:demo,
# then start the services and an Nginx on BASE_URL.

BASE_URL=http://127.0.0.1 CART_ID=<uuid> PRODUCT_ID=<uuid> `
  pnpm test:k6                       # runs all four k6 files

BASE_URL=http://127.0.0.1 pnpm test:e2e   # Playwright, Chromium
```

k6 **v2.4.0** was downloaded into a temp directory (no system-wide install) and
run against the Nginx edge. `@playwright/test` 1.64.0 is pinned as a devDependency
for the a11y/SEO gate; Chromium 1248 was already present in the runner cache.

## Coverage ledger — spec claim vs file

| Claim in `Documentation/9.Testing.md` | Suite | Status |
|---|---|---|
| `cart-mutation.js`, seeded 200-item cart, p(99) < 100ms | `k6/cart-mutation.js` | ran: 100% checks, p99 1.6s — threshold failed |
| `pdp-400-variants.js` | `k6/pdp-400-variants.js` | ran PASS: p99 36ms, 100% checks |
| `suggest-burst.js` (cold vs Redis-hit) | `k6/suggest-burst.js` | ran PASS (warm): p99 8.8ms, 100% checks |
| `checkout-ratelimit.js` (5/s → 429) | `k6/checkout-ratelimit.js` | ran FAIL: zero 429s (no limiter deployed) |
| Playwright: search | `playwright/search.spec.js` | ran, failed: searchbox is behind a trigger |
| Playwright: cart | `playwright/cart.spec.js` | ran, failed: no cart link after add |
| Playwright: checkout | `playwright/checkout.spec.js` | ran, failed: password label ambiguous |
| Playwright: CMS publish → storefront reflect | `playwright/cms-publish.spec.js` | ran, failed: no CMS admin route at the edge |
| axe a11y scan | `playwright/a11y-seo.spec.js` | ran via injected `axe-core`; passed after the storefront fix, with an intermittent footer-contrast finding on an earlier run |
| screenshot comparison | `playwright/a11y-seo.spec.js` | baseline refreshed after the storefront color fix; no approved reference baseline exists yet, so no comparison ran |
| Lighthouse SEO claims | `playwright/a11y-seo.spec.js` | static equivalents for title/canonical/OG/JSON-LD/sitemap/robots implemented; the Lighthouse binary remains absent |
| prototype → Next visual parity | `scripts/visual-parity.mjs` | opt-in harness below; run on demand, not a default gate |

The thresholds live beside each script. `cart-mutation.js` asserts `p(99)<100`;
the cold/warm suggest scenarios have separate thresholds so a cold miss cannot
mask a warm regression. The checkout suite counts 429s in a k6 `Counter` and
asserts `count>0` — a 200 is the correct answer for requests under the limit.

## Claims the spec makes that these suites do NOT cover

`9.Testing.md §6` also claims axe a11y scans, per-token screenshot comparisons
and Lighthouse SEO checks. `pnpm test:a11y-seo` now covers axe (injected from
the local `axe-core`), a screenshot baseline, and the DOM/HTTP half of the SEO
claims. Still absent: a real Lighthouse run (binary not installed), a stored
approved screenshot baseline to compare against (only the first-run capture
exists), and per-token screenshot variants beyond the 1280px home baseline.
Treating the ledger as "full spec coverage" would be false, so the gaps stay
explicit.

## Visual parity harness (tst-004)

`pnpm test:visual-parity` compares the final prototype (`storefront.html`) with
the rebuilt Next storefront at 1536x900 and 375x812. It is **opt-in**: it is not
in `pnpm test:local`, `pnpm test:e2e` or `ci/reusable-build.yml`, because it
serves a second origin and, when no Next server is already listening, spawns a
`next dev` process. The browser harness rejects `file:` URLs, so the prototype
is served from loopback on an ephemeral port; the route is appended as a hash
(`#/products`, `#/product/ocean-linen-relaxed-shirt`, …) to match the SPA router.

It captures both sides with the same viewport, reduced motion and bounded
font/image settle waits, then reports a per-route changed ratio from `pixelmatch` + `pngjs`
(`changed pixels / total pixels`). Screenshots and a readable diff image are
written to `.tmp/visual-parity/` (gitignored) as `<route>-<viewport>-{prototype,next,diff}.png`.
`PASS` means a literal 0% diff; `DIFF` is a report, not a gate; `FAIL` is a
capture/diff error and sets exit code 1.

| Route | Prototype hash | Next path | Needs to render meaningfully |
|---|---|---|---|
| home | `#/` | `/` | cms, catalog |
| products | `#/products` | `/products` | cms, catalog |
| pdp | `#/product/ocean-linen-relaxed-shirt` | `/products/ocean-linen-relaxed-shirt` | cms, catalog |
| cart | `#/cart` | `/cart` | cart, catalog |
| checkout | `#/checkout` | `/checkout` | cart, order, auth + access cookie |
| account | `#/account` | `/account` | auth, order + access cookie |
| wishlist | `#/wishlist` | `/wishlist` | auth, catalog |
| compare | `#/compare` | `/compare` | nothing (empty state) |
| signin | `#/signin` | `/signin` | nothing (CMS falls back to builtins) |
| blog | `#/blog` | `/blog` | cms |
| about | `#/about` | `/about` | cms |

A route is `SKIP`ped with an explicit reason when a required service probe
fails or when a guarded route has no access cookie — `proxy.ts` would redirect
`/account` and `/checkout` to `/signin`, so a screenshot of the redirect would
not be a parity result. `SKIP` never counts as 0% diff.

```powershell
# Fresh Next dev process on port 3137 (stopped by the harness on exit):
pnpm test:visual-parity

# Or point at an already-running storefront (must serve Next's /_next/ assets):
$env:NEXT_BASE_URL = 'http://127.0.0.1:3000'; pnpm test:visual-parity

# With live services and a real access token (unlocks guarded routes):
$env:VISUAL_PARITY_ACCESS_COOKIE = '<sf_at value>'; pnpm test:visual-parity
```

Other overrides: `PROTOTYPE_HTML` (default `E:/E-Commerce/storefront.html`),
`NEXT_PORT` (default 3137), `AUTH_SVC_URL`, `CMS_BASE_URL`, `CATALOG_SVC_URL`,
`CART_SVC_URL`, `ORDER_SVC_URL`, `SEARCH_SVC_URL`, `ANALYTICS_SVC_URL`.
The harness stops the browser, the prototype server and any Next process it
started in a `finally` block; a server it did not start is left untouched.

## Earlier live run (no edge, 2026-11-26)

`BASE_URL=http://127.0.0.1:3000 pnpm test:e2e` ran 10 tests: 2 passed
(reduced-motion, screenshot baseline), 2 skipped (checkout — no
`E2E_CUSTOMER_PASSWORD`; CMS publish — no `/api/cms` edge route), 6 failed. The
new a11y/SEO checks found real storefront defects: `color-contrast` 2.81:1 on
the Sale nav link, `/sitemap.xml` 404, and no Open Graph/JSON-LD on `/`. The
four original browser suites could not pass because there is no Nginx edge in
the compose stack and no seeded fixture ids; the storefront itself was already
serving on port 3000. At that time `pnpm test:k6` could not run because the k6
binary was absent.

## Edge-backed live run (2026-11-26, after the storefront fix)

A public `nginx:stable-alpine` container mounted `nginx/nginx.conf` on
`ecom-net`, with each upstream name added as a host-gateway alias and published
on port 8080. Verified through the edge: `/health`, `/`, all seven service
`/health` and `/health/ready` prefixes, `/api/catalog/catalog/products` (200),
`/api/cart/cart` and `/api/order/orders` (401 — guard reached), and 502 for the
unstarted cms/import upstreams. Health routes are exact; API paths are rewritten
by the configured prefix, so the k6 scripts were corrected from the old
`/api/<svc>/v1/...` form to the edge's `/api/<svc>/...` form.

`BASE_URL=http://127.0.0.1:8080 pnpm test:e2e`: **5 passed / 5 failed / 0 skipped**.
A standalone `pnpm test:a11y-seo` after the storefront fix: **5 passed / 1 failed**;
the remaining failure is the pre-existing search-focus assertion (the sheet
focuses its input on open, so Tab moves to Cancel), left untouched here. An
earlier standalone run found two footer `color-contrast` violations before the
restarted storefront settled. The screenshot baseline was intentionally deleted
and recreated after the color change; it is a fresh baseline, not a comparison.
Lighthouse was **not** run (binary absent) and remains unverified; the gap is
kept explicit rather than claimed as covered.

k6 v2.4.0 (temp install): the chained `pnpm test:k6` stopped at `cart-mutation`
with **100% checks but p99 1.6s vs the 100ms threshold**. Run individually:
`pdp-400-variants` PASS (p99 36ms, 100% checks), `suggest-burst` PASS (p99 8.8ms,
100% checks), `checkout-ratelimit` FAIL (zero 429s — no checkout rate limiter is
deployed in order-svc or the edge config). Fixtures were a 400-variant product
and a 200-line guest cart seeded through Postgres; the k6 scripts were fixed to
send `x-session-id` + `x-idempotency-key` and a valid checkout body.

## Required environment

| Variable | Used by |
|---|---|
| `BASE_URL` | both suites, default `http://127.0.0.1` |
| `INTERNAL_SERVICE_KEY` | internal service headers |
| `CART_ID` (guest `x-session-id`), `PRODUCT_ID`, `VARIANT_IDS` | cart k6 (one variant per VU), checkout k6, PDP k6 |
| `TOKEN` | checkout k6 |
| `SUGGEST_MODE=cold` | suggest k6 (flush Redis first) |
| `E2E_CUSTOMER_EMAIL`, `E2E_CUSTOMER_PASSWORD` | checkout Playwright |
| `E2E_SECTION_KEY`, `E2E_SECTION_PATH` | CMS publish Playwright |

No credentials or fixture ids are checked in.
