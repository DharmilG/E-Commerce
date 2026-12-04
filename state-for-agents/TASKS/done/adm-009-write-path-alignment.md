# adm-009 — admin forms and BFF response schemas aligned

Status: done (2026-11-29).

Aligned SCREEN_FIELDS with @ecom/contracts: section key/type/pageKey/content/
settings/isActive, page title/seo/blocks/isActive, blog title/slug/status/
categoryId/content/seo with status restricted to draft|published, and the full
footer document. SectionsManager now sends { pageKey, orderedKeys } for reorder,
{ fromPageKey, toPageKey } for clone, isActive for publish, and parses JSON
fields. BlogsManager sends content/categoryId/seo and strips slug on PATCH.

BFF fixes: write methods use an opaque response schema; badgesResponseSchema
accepts catalog's { data: [...] } envelope; DELETE no longer requires a JSON
body; admin page route uses PATCH.

Live verification in Chrome: footer PUT 200, navigation PUT 200, section
PATCH with { isActive:false } 200 (reverted to true), blog POST 201 and DELETE
200 (test post removed), badges GET 200, section type select shows 14 options.

Verified: 32 files / 123 tests, pnpm lint 0 warnings, pnpm typecheck clean.
