# sf-110 — demo catalogue fallback

Status: done (2026-12-01). `lib/fallback/demoCatalog.ts` is what a shopper sees
while catalog-svc is down: seven products with committed
`public/media/seed/products/*.png` covers, real demo-manifest prices, and —
after the first browser pass — the *denormalised* fields the live row carries
(`primaryImageUrl`, `images[]`, `categoryId/Slug/Name`, `brandId/Slug/Name`),
because the card reads `primaryImageUrl` and the rail reads the brand list. The
detail row also carries `options: []`, `variants: []` and a `shortDescription`,
the three fields `buildProductJsonLd` and the PDP read unconditionally; the
first offline render of the PDP crashed on `product.variants.length` until the
showcase grew them.

Silent by design: no chip, no banner, no copy mentioning the outage except the
demo PDP's own description. Outage is an operations fact; the flag is the
observable, and the flag is what disables cart mutations.

Verification: `/products` renders the rail (Apparel, Shoes, Next.7 Studio,
Fieldnotes, tags, price bounds) and seven demo cards; `/products/linen-shirt`
renders the demo PDP with the buy box disabled; `/products/no-such-thing` stays
a 404. 263 files / 1738 tests, tsc and build green.