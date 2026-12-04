# sf-117 — the outage shell is this shop, with a megamenu

Status: done (2026-12-02). Three user-reported symptoms, three causes, one seam.

## What the user saw

"Products page or category pages → there are no products, instead it shows this
page doesn't exist", plus "footer and header show a different shop name", plus
"there must be a megamenu".

## Causes

1. **The header branded itself "SHOP" while the footer said "Next.7."**
   `lib/shell/navSettings.ts` built `logo.wordmark = "SHOP"`, and
   `DEMO_NAV_INPUT` declared no logo at all, so `resolveNavSettings` kept the
   builtin. The demo seed has no navigation document, so `fetchNavSettings` always
   falls back to `DEMO_NAV_INPUT` — meaning every install painted the wrong brand.
   Fix: builtin → `"Next.7"` (matching `SITE_NAME`) and the fallback declares its
   own logo.

2. **Every header link was a 404.** The fallback nav linked `/new`, `/clothing`,
   `/brands`, `/sale`, and an announcement CTA to `/shipping` — none of which
   `app/` mounts. Clicking anything in the header during an outage answered
   Next's "this page doesn't exist". Fix: only routes the app serves, or listing
   filters the offline catalogue can resolve.

3. **No megamenu.** `MegaMenu`, `megaMenuModel.ts` (`normalizeNavGroups`,
   `resolveMegaMenu`) and `Navbar.tsx:123` were all built and wired — the
   fallback nav simply carried no `groups`, so the renderer had nothing to show.
   Fix: the fallback supplies real groups (Clothing / Shoes with descriptions,
   badges and product links) and the Journal group; verified open in the browser
   with cms-svc down.

4. **Four of six categories did not exist offline.** My sf-116 footer linked
   `home-living` and `electronics` while the offline showcase carried only
   apparel and shoes, so those filters answered "Category not found" — the page
   the shopper wanted did not exist. Fix: the whole seeded taxonomy, with real
   slugs and committed category art.

## Decisions

- **Empty categories, not invented products.** The four categories with no
  committed product image carry no rows; the page renders the honest "Nothing is
  listed under this filter yet". Rejected: filling them with the other nine
  seeded products and reusing the seven committed photos — a linen shirt
  photographed as headphones is a worse lie than an empty category.
- **No brand `logoUrl`.** The seeded marks are Iconify CDN URLs and an offline
  fallback must not depend on a CDN, so the brand strip filters them out and
  renders nothing offline rather than a broken image.
- **The guard is a route allowlist, not a snapshot.**
  `test/lib/shell/demoFallbackShell.test.ts` walks every demo href against the
  routes `app/` actually mounts (plus `/products/<slug>` and `/blog/<slug>` for
  slugs the showcase carries) and fails on any link that would answer "this page
  doesn't exist" — so a future edit that adds a link cannot reintroduce this.

## Verification

268 files / **1782 tests**, `tsc --noEmit` clean, `next build --webpack` green.
Browser proof with every service down: header wordmark "Next.7", announcement CTA
resolves, nav links all real routes, and clicking "All products" opens a two-group
megamenu (CLOTHING / SHOES) with descriptions and live product links. All six
category filters and both brand filters render with their real titles; the four
without committed product art show the honest empty state.

`navbar-mount.test.tsx`'s `"SHOP"` assertion became `SITE_NAME` — that assertion
was the drift, not the truth.