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

k6 is an external binary and is **not** available here. `@playwright/test`
1.64.0 is pinned as a devDependency for the a11y/SEO gate; Chromium 1248 was
already present in the runner's browser cache.

## Coverage ledger — spec claim vs file

| Claim in `Documentation/9.Testing.md` | Suite | Status |
|---|---|---|
| `cart-mutation.js`, seeded 200-item cart, p(99) < 100ms | `k6/cart-mutation.js` | written, unverified |
| `pdp-400-variants.js` | `k6/pdp-400-variants.js` | written, unverified |
| `suggest-burst.js` (cold vs Redis-hit) | `k6/suggest-burst.js` | written, unverified |
| `checkout-ratelimit.js` (5/s → 429) | `k6/checkout-ratelimit.js` | written, unverified |
| Playwright: search | `playwright/search.spec.js` | written, unverified |
| Playwright: cart | `playwright/cart.spec.js` | written, unverified |
| Playwright: checkout | `playwright/checkout.spec.js` | written, unverified |
| Playwright: CMS publish → storefront reflect | `playwright/cms-publish.spec.js` | written, unverified |
| axe a11y scan | `playwright/a11y-seo.spec.js` | implemented with `axe-core`, ran and found one real `color-contrast` violation |
| screenshot comparison | `playwright/a11y-seo.spec.js` | baseline capture implemented; first run created the baseline, so no pixel comparison was possible yet |
| Lighthouse SEO claims | `playwright/a11y-seo.spec.js` | static equivalents for title/canonical/OG/JSON-LD/sitemap/robots implemented; the Lighthouse binary remains absent |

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

## Live run (2026-11-26)

`BASE_URL=http://127.0.0.1:3000 pnpm test:e2e` ran 10 tests: 2 passed
(reduced-motion, screenshot baseline), 2 skipped (checkout — no
`E2E_CUSTOMER_PASSWORD`; CMS publish — no `/api/cms` edge route), 6 failed. The
new a11y/SEO checks found real storefront defects: `color-contrast` 2.81:1 on
the Sale nav link, `/sitemap.xml` 404, and no Open Graph/JSON-LD on `/`. The
four original browser suites could not pass because there is no Nginx edge in
the compose stack and no seeded fixture ids; the storefront itself was already
serving on port 3000. `pnpm test:k6` could not run: the `k6` binary is absent
(`'k6' is not recognized`), and npm has no installable k6 executable here.

## Required environment

| Variable | Used by |
|---|---|
| `BASE_URL` | both suites, default `http://127.0.0.1` |
| `INTERNAL_SERVICE_KEY` | internal service headers |
| `CART_ID`, `PRODUCT_ID`, optional `VARIANT_ID` | cart k6, checkout k6 |
| `TOKEN` | checkout k6 |
| `SUGGEST_MODE=cold` | suggest k6 (flush Redis first) |
| `E2E_CUSTOMER_EMAIL`, `E2E_CUSTOMER_PASSWORD` | checkout Playwright |
| `E2E_SECTION_KEY`, `E2E_SECTION_PATH` | CMS publish Playwright |

No credentials or fixture ids are checked in.
