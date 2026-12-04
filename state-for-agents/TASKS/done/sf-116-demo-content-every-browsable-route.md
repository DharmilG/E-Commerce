# sf-116 — demo content so every browsable route survives an outage

Status: done (2026-12-02). The user's requirement, verbatim: "include fallbacks of
demo data in each page so any one can at least browse website, and it must not
have any info about what is in that".

## What ships

**Committed demo content** (`lib/fallback/demoCms.ts`): home sections (hero,
newest products, categories, journal teaser), three journal posts, the
about/privacy/terms page documents and the full footer document — every one
shaped to the contracts schemas the client already validates through, drawn from
`public/media/seed` media, and walking the same parse path as a live document.

**The CMS client root substitutes** (`lib/cms/client.ts`): a dead cms-svc answers
with those documents, so home, journal, legal pages and footer render content
instead of the `temporarily unavailable` faces they showed before this wave.

**The search box answers** (`lib/search/client.ts`): `/search/suggest` returns
the demo catalogue filtered by the shopper's own query. `/search/trending`
deliberately does not — trending is a popularity statistic and a demo one would
be a fabricated number.

**An id-named read may not be answered with the wrong rows**
(`lib/fallback/demoCatalog.ts` + `catalogClient`): the map ignored `ids`, so cart
hydration, compare, wishlist and recently-viewed received the seven showcase rows
for whatever ids the caller named. An id-named read is answered only when the
showcase carries every id; otherwise it declines and the caller shows its own
outage face.

## Decisions, each with its rejected alternative

1. **The substitution lives at the client root, once per service** — the same
   seam as the health probe (sf-108/111). Rejected: per-page fallbacks, which
   drift and which a new route forgets.
2. **Only an outage substitutes.** A 404 stays a 404 (a slug the offline journal
   does not carry is a 404, exactly as a product the showcase lacks is), a 400
   stays a 400, a contract mismatch stays a mismatch. Rejected: substituting on
   any failure, which hides real absence.
3. **A preview token never substitutes** — an admin reading a draft must be told
   the service is down, not shown a demo and left believing a draft is
   published.
4. **Theme and navigation are left alone.** `DEFAULT_THEME` and `DEMO_NAV_INPUT`
   already own those cascades; a second demo layer is two places to keep in sync.
   The footer's minimal shell therefore only serves a document-*less* read now.
5. **The fallback is silent.** A test walks the rendered text (not ids, keys or
   slugs) and fails on offline/demo/placeholder/unavailable copy — a shopper
   browsing the offline storefront is never told anything is a substitute.
6. **`productIds`/`categoryIds`/`brandId` are UUID-validated** by the section
   schemas, so the demo sections use `source: "newest"` and the omitted-ids
   "every active row" rules rather than `demo-*` ids. A manual list would have
   failed to validate.

## Two bugs this wave found in its own code

- `suggest` was keyed wrong: `/search/suggest` resolved to the parent `search`,
  so the first version of the fallback never fired. Fixed by adding `suggest` to
  the resource-word list.
- The demo `ids` filter gated but never filtered — `demoProductListResponse`
  returned every row, so "can serve these ids" was a lie that served the wrong
  rows.

## Verification

267 files / **1775 tests**, `tsc --noEmit` clean, `next build --webpack` green.
Browser proof with **every service down** (auth, catalog, cart, order, cms): `/`
(hero + products + categories + journal teaser), `/products`,
`/products?category=apparel` (4 apparel rows, titled Apparel),
`/products/<demo slug>`, `/products/<unknown>` (404 face), `/blog`,
`/blog/<demo slug>`, `/blog/<unknown>` (404 face), `/about`, `/privacy`,
`/terms` — all 200 with content and no error face; `/api/search/suggest?q=linen`
answers demo rows; `/api/search/trending` stays 503 (fails closed).

One verification artifact worth recording: a browser request can be answered
from a **live cached CMS response** (the Data Cache) while cms-svc is down —
stale-while-revalidate is the intended behaviour, and the demo fallback only
fires once the entry expires. Clearing `.next` and re-loading proved the
substitution path; a shell request without cookies can hit a prerendered entry
and see the same. Neither is a bug; both are the cache working.

Deliberately *not* faked: `/cart`, `/checkout`, `/account/*`, `/orders`,
`/wishlist` and the auth forms — private and mutation paths show their existing
error faces, because inventing a cart, an order or a session is worse than an
honest outage.