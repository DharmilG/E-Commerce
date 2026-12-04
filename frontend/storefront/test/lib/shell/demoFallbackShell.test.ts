/**
 * The outage shell must be *this shop*, not generic boilerplate.
 *
 * Three regressions this file exists to prevent:
 *
 * 1. The header and the footer disagreed — the nav builtin wordmark said "SHOP"
 *    while the footer said "Next.7", on every install with no CMS navigation
 *    document (which is every fresh one).
 * 2. The fallback nav linked five routes the app never mounts, so clicking
 *    anything in the header during an outage answered "this page doesn't exist".
 * 3. The fallback nav carried no mega-menu groups, so the header had no megamenu
 *    to show even though the renderer, model and wiring all existed.
 */
import { describe, expect, it } from "vitest";
import { DEMO_NAV_INPUT } from "@/lib/shell/demoNavInput";
import { DEFAULT_NAV_SETTINGS } from "@/lib/shell/navSettings";
import { resolveNavSettings } from "@/lib/shell/resolveNav";
import { normalizeNavGroups } from "@/lib/shell/megaMenuModel";
import { SITE_NAME } from "@/lib/site";
import { CMS_PAGE_ROUTES } from "@/lib/cms/loadDocuments";
import { DEMO_CATEGORIES, DEMO_PRODUCTS } from "@/lib/fallback/demoCatalog";

/** The routes this app actually mounts — the allowlist for every demo href. */
const REAL_ROUTES = new Set([
  "/",
  "/products",
  "/blog",
  "/about",
  "/privacy",
  "/terms",
  "/cart",
  "/checkout",
  "/signin",
  "/signup",
  "/forgot",
  "/account",
  "/account/orders",
  "/wishlist",
  "/compare",
  "/robots.txt",
  "/sitemap.xml",
]);

/** A route plus an optional `?category=`/`?brand=` filter the demo catalogue can resolve. */
function hrefIsReal(href: string): boolean {
  const [path, query] = href.split("?");
  if (!REAL_ROUTES.has(path)) {
    // A dynamic segment: /products/<slug> and /blog/<slug> are real only for a
    // slug the demo catalogue/journal carries — anything else is a 404 face.
    const match = /^\/(products|blog)\/([^/]+)$/.exec(path);
    if (match === null) return false;
    const [, kind, slug] = match;
    const known = kind === "products"
      ? DEMO_PRODUCTS.map((product) => product.slug)
      : ["linen-does-summer", "fourteen-pieces-one-winter", "who-makes-your-shirt"];
    if (!known.includes(slug)) return false;
  }
  if (query === undefined) return true;
  const params = new URLSearchParams(query);
  for (const [key, value] of params) {
    if (key === "category") {
      if (!DEMO_CATEGORIES.some((category) => category.slug === value)) return false;
      continue;
    }
    // sort/limit/q are listing params the demo catalogue answers.
    if (!["sort", "limit", "q"].includes(key)) return false;
  }
  return true;
}

describe("the outage shell", () => {
  it("brands the header with the site name, matching the footer", () => {
    expect(DEFAULT_NAV_SETTINGS.logo.wordmark).toBe(SITE_NAME);
    expect(SITE_NAME).toBe("Next.7");
    expect(DEMO_NAV_INPUT.shared?.logo?.wordmark).toBe(SITE_NAME);
    // The resolver merges the builtin under a CMS scope that declares no logo,
    // which is exactly the fresh-install case that used to paint "SHOP".
    const resolved = resolveNavSettings({ settings: DEMO_NAV_INPUT, global: null });
    expect(resolved.logo.wordmark).toBe(SITE_NAME);
  });

  it("keeps the builtin branding when the CMS scope says nothing about the logo", () => {
    const resolved = resolveNavSettings({ settings: null, global: null });
    expect(resolved.logo.wordmark).toBe(SITE_NAME);
  });

  it("links only at routes the app mounts and filters the showcase can resolve", () => {
    const links = DEMO_NAV_INPUT.shared?.links?.items ?? [];
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(hrefIsReal(link.href), `${link.label} → ${link.href}`).toBe(true);
    }
    for (const item of DEMO_NAV_INPUT.shared?.announcement?.items ?? []) {
      if (item.cta) expect(hrefIsReal(item.cta.href), `announcement → ${item.cta.href}`).toBe(true);
    }
    for (const page of Object.values(CMS_PAGE_ROUTES)) {
      expect(REAL_ROUTES.has(`/${page}`)).toBe(true);
    }
  });

  it("carries a megamenu, so the existing renderer has something to show", () => {
    const links = DEMO_NAV_INPUT.shared?.links?.items ?? [];
    const withGroups = links.filter((link) => link.groups !== undefined);
    expect(withGroups.length).toBeGreaterThan(0);

    for (const link of withGroups) {
      const groups = normalizeNavGroups(link.groups);
      expect(groups.length).toBeGreaterThan(0);
      for (const group of groups) {
        expect(group.items.length).toBeGreaterThan(0);
        for (const item of group.items) {
          expect(hrefIsReal(item.href), `${item.label} → ${item.href}`).toBe(true);
        }
      }
    }
  });

  it("resolves the megamenu through the shipped resolver", () => {
    const resolved = resolveNavSettings({ settings: DEMO_NAV_INPUT, global: null });
    const mega = resolved.links.items.find((link) => link.groups && link.groups.length > 0);
    expect(mega).toBeDefined();
    if (mega === undefined) return;
    // Groups survive the resolver's own normalization, so the wired renderer
    // receives real data rather than an empty list.
    expect(mega.groups?.length).toBeGreaterThan(0);
    expect(mega.groups?.[0].items.length).toBeGreaterThan(0);
  });

  it("keeps the link count inside the shell budget", () => {
    const links = DEMO_NAV_INPUT.shared?.links?.items ?? [];
    const maxItems = DEMO_NAV_INPUT.shared?.links?.maxItems ?? 5;
    expect(links.length).toBeLessThanOrEqual(maxItems);
  });

  it("advertises no category the offline catalogue cannot resolve", () => {
    // The footer (demo and seeded) links all six; the showcase must carry them
    // all or those links are 404 faces. This is the sf-116 regression.
    const slugs = new Set(DEMO_CATEGORIES.map((category) => category.slug));
    const footer = ["apparel", "shoes", "home-living", "electronics"];
    for (const slug of footer) {
      expect(slugs.has(slug), `showcase is missing ${slug}`).toBe(true);
    }
    // Every seeded category has committed art.
    for (const category of DEMO_CATEGORIES) {
      expect(category.imageUrl?.startsWith("/media/seed/categories/")).toBe(true);
    }
    // Products only sit in categories that exist.
    const known = new Set(DEMO_CATEGORIES.map((category) => category.slug));
    for (const product of DEMO_PRODUCTS) {
      expect(known.has(product.categorySlug ?? ""), `${product.slug}`).toBe(true);
    }
  });
});