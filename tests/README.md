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

k6 is an external binary; `@playwright/test` is installed by the runner with
`npx playwright install`. Neither is a dependency of this repo — adding them
would force a lockfile change for suites that cannot run here.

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

The thresholds live beside each script. `cart-mutation.js` asserts `p(99)<100`;
the cold/warm suggest scenarios have separate thresholds so a cold miss cannot
mask a warm regression. The checkout suite counts 429s in a k6 `Counter` and
asserts `count>0` — a 200 is the correct answer for requests under the limit.

## Claims the spec makes that these suites do NOT cover

`9.Testing.md §6` also claims axe a11y scans, per-token screenshot comparisons
and Lighthouse SEO checks. Those are **not** implemented here; this task adds
only the k6 and Playwright suites it names. Treating the ledger above as
"full spec coverage" would be false, so the gaps stay explicit.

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
