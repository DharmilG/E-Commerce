# sf-112 — degraded listing, PDP and buy box

Status: done (2026-12-01). `loadListingPage` returns `fallback: true` whenever
any read it depends on was substituted, and `/products` renders the demo grid
instead of `ErrorState` — the old branch (`!ok && isFallbackResult`) could never
be true, because a substituted result is `ok: true`. The route exposes
`data-fallback` on the listing, `ListingShell`/`ListingGridIsland` take
`cartDisabled` (load-more is removed, not disabled — an offline cursor is a lie),
and the PDP takes the same flag into `PurchasePanel`, which disables Add to cart
while the label stays honest. An unknown slug during an outage renders the
route's 404 face rather than a different product.

Also closed: `FilterRail` crashed on `brands.map` during the first offline
render because the demo brand list had been returned in the wrong envelope
(`{brands}` instead of `{data}`), which is why the fallbacks now speak the
response shapes the client unwraps.

Verification: browser pass with catalog-svc, cart-svc and order-svc stopped —
listing, PDP, 404, home and BFF all render demo content with no error face; buy
box disabled. 263 files / 1738 tests, tsc and build green.