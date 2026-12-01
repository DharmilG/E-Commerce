# sf-111 — resilient transport at the client root

Status: done (2026-12-01). `lib/http/resilient.ts` wraps the `Perform` a client
already receives, so the health probe and the fallback install at the client
root and no method body changes:

```ts
createCatalogClient(resilientClient(createServiceClient("catalog"), "catalog", {
  products: (req) => ...,
  facets: () => DEMO_FACETS,
}));
```

The wrapper never second-guesses a healthy answer (it returns before probing),
never substitutes a non-GET, and resolves the method key from the request path
with `api`/`vN` prefixes stripped so `/api/v1/catalog/products` and
`/api/v1/catalog/products/:slug` key as `products`. `relay()` inside the catalog
client is the other half: every method reshapes its payload, and a reshape that
dropped `fallback` would silently erase the only signal the grid and the buy box
read.

Verification: `test/lib/http/resilient.test.ts` (5 adversarial cases — probes
the right service, probes exactly once, does not touch the fallback when the
service is up, passes the request so a fallback can read its query, never probes
a write, keeps a real 404) plus `test/lib/catalog/fallback-wiring.test.ts`
(2 cases driving the real client and the real listing loader). 263 files /
1738 tests, tsc and build green.