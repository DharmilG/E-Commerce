# sf-106 — footer empty-document fallback

Status: done (2026-11-30). cms-svc returns `{ footer: {} }` for an unconfigured footer and the schema accepts it, so `footer === null` never fired and the CMS face painted a wordmark-only footer. Added hasFooterContent and made Footer fall back to the minimal shell. Existing footer tests updated to the corrected expectation. 258 files / 1718 tests, tsc and build green.
