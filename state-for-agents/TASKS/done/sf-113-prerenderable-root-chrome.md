# sf-113 — prerenderable root chrome

Status: done (2026-12-01). The root layout no longer awaits `connection()`.
Every read it makes already goes through `cmsFetchCache`
(`next: { tags, revalidate: 300 }`), so the chrome is prerendered once and served
from the Data Cache, and `POST /api/revalidate` — the cms-svc publish webhook —
drops it on the next request. Waiting on a request-scoped signal forced every
route to re-render its chrome on every hit and blocked the static shell
entirely; the reads are total (stale cache → built-in theme/nav/footer), so the
shell is also the outage face.

Build output after the change: `○ /blog`, `● /blog/[slug]`, `○ /cart`,
`○ /checkout`, `○ /privacy`, `○ /terms`, `○ /wishlist` prerender; `/`, `/products`
and `/products/[slug]` stay `ƒ` because they read request data, which is what
Partial Prerendering (`cacheComponents`) is for — see the follow-up below.

Verification: 263 files / 1738 tests, `tsc --noEmit`, `next build --webpack`
green; browser pass over `/`, `/products`, a PDP, a 404 and `/blog`.

Follow-up filed: `sf-114` (cacheComponents migration — PPR shell for the
commerce routes).