/**
 * Adversarial wiring test: the resilient root and the listing loader must
 * together produce demo content when catalog-svc is down. Each test drives the
 * real `catalogClient()` with a failing transport, so a regression in the
 * proxy, the method key or the loader's branch shows up here rather than on a
 * shopper's screen as an error page.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCatalogClient, catalogClient as realClient } from "@/lib/catalog/client";
import { resilientClient } from "@/lib/http/resilient";
import type { Perform } from "@/lib/http/result";
import { loadListingPage } from "@/lib/catalog/listingPage";
import { resetServiceHealth } from "@/lib/services/health";

beforeEach(() => {
  resetServiceHealth();
});

function deadPerform(): Perform {
  return (async () => ({
    ok: false as const,
    kind: "unavailable" as const,
    status: 0,
    code: "NETWORK_ERROR",
    message: "unreachable",
  })) as unknown as Perform;
}

describe("catalog fallback wiring", () => {
  it("flags listProducts as a fallback when the service is down", async () => {
    const client = createCatalogClient(
      resilientClient(deadPerform(), "catalog", {
        products: (req) => ({ items: [{ slug: String(req.query?.q ?? "demo") }] }),
        facets: () => ({ categories: [], brands: [], tags: [], minPrice: 0, maxPrice: 0 }),
        categories: () => [],
        brands: () => [],
      }, { probe: false }),
    );

    const result = await client.listProducts({ limit: 10 });
    expect(result.ok).toBe(true);
    // The flag is the whole contract: it is what disables cart mutations.
    expect(result.ok && result.fallback).toBe(true);
  });

  it("loads the listing as demo data rather than an error when catalog is down", async () => {
    // Drive the loader through a client whose every read is an offline
    // fallback, so the loader's own branch decides the outcome.
    const offline = {
      listProducts: async () => ({ ok: true as const, fallback: true, data: { items: [], nextCursor: null } }),
      getProduct: async () => ({ ok: false as const, kind: "not-found" as const, status: 404, code: "NOT_FOUND", message: "nope" }),
      getFacets: async () => ({
        ok: true as const, fallback: true,
        data: { categories: [], brands: [], tags: [], minPrice: 0, maxPrice: 100 },
      }),
      listCategories: async () => ({ ok: true as const, fallback: true, data: [] }),
      listBrands: async () => ({ ok: true as const, fallback: true, data: [] }),
      getCategory: async () => ({ ok: true as const, fallback: true, data: { id: "demo", name: "Apparel", slug: "apparel" } }),
      getBrand: async () => ({ ok: true as const, fallback: true, data: { id: "demo", name: "Next.7", slug: "next7" } }),
    };
    vi.spyOn(await import("@/lib/catalog/client"), "catalogClient")
      .mockReturnValue(offline as unknown as ReturnType<typeof realClient>);
    const listing = await loadListingPage({});
    vi.restoreAllMocks();

    expect(listing.ok).toBe(true);
    if (listing.ok) {
      // Demo rows must render, not an ErrorState.
      expect(listing.data.items.length).toBeGreaterThan(0);
      expect(listing.data.title).toBe("All products");
    }
  });

  // A substituted read is `ok: true`, so a branch written as `!ok && fallback`
  // is unreachable by construction. These three cases exist because that exact
  // shape shipped once: the listing showed an error page, and a category the
  // offline showcase does not carry crashed on `category.data.id`.
  describe("the flag is the branch, not the failure", () => {
    function offlineClient(slug: string) {
      const missing = { ok: true as const, fallback: true, data: null };
      return {
        listProducts: async () => ({ ok: true as const, fallback: true, data: { items: [], nextCursor: null } }),
        getFacets: async () => ({
          ok: true as const, fallback: true,
          data: { categories: [], brands: [], tags: [], minPrice: 0, maxPrice: 100 },
        }),
        listCategories: async () => ({ ok: true as const, fallback: true, data: [] }),
        listBrands: async () => ({ ok: true as const, fallback: true, data: [] }),
        getCategory: async (requested: string) => (requested === slug
          ? { ok: true as const, fallback: true, data: { id: "demo-cat-shoes", name: "Shoes", slug: "shoes" } }
          : missing),
        getBrand: async (requested: string) => (requested === slug
          ? { ok: true as const, fallback: true, data: { id: "demo-brand-atelier-vera", name: "Atelier Vera", slug: "atelier-vera" } }
          : missing),
      };
    }

    async function load(params: Record<string, string>, slug: string) {
      vi.spyOn(await import("@/lib/catalog/client"), "catalogClient")
        .mockReturnValue(offlineClient(slug) as unknown as ReturnType<typeof realClient>);
      const result = await loadListingPage(params);
      vi.restoreAllMocks();
      return result;
    }

    it("serves the offline showcase for a category the demo catalogue carries", async () => {
      const listing = await load({ category: "shoes" }, "shoes");
      expect(listing.ok).toBe(true);
      if (!listing.ok) return;
      expect(listing.fallback).toBe(true);
      expect(listing.data.title).toBe("Shoes");
      // The shopper's filter applies to the showcase, it is not ignored.
      const urls = listing.data.items.map((item) => item.url);
      expect(urls).toContain("/products/loafer");
      expect(urls).not.toContain("/products/linen-shirt");
    });

    it("keeps an unknown category a 404 instead of crashing or substituting", async () => {
      // A slug outside the whole seeded taxonomy, not merely one the showcase
      // lacks: since sf-117 the offline catalogue carries all six categories.
      const listing = await load({ category: "kitchen-sinks" }, "shoes");
      expect(listing.ok).toBe(false);
      if (listing.ok) return;
      expect(listing.kind).toBe("not-found");
      expect(listing.scope).toBe("category");
      expect(listing.slug).toBe("kitchen-sinks");
    });

    it("keeps an unknown brand a 404", async () => {
      const listing = await load({ brand: "no-such-brand" }, "atelier-vera");
      expect(listing.ok).toBe(false);
      if (listing.ok) return;
      expect(listing.kind).toBe("not-found");
      expect(listing.scope).toBe("brand");
    });

    it("serves the offline showcase for a brand the demo catalogue carries", async () => {
      const listing = await load({ brand: "atelier-vera" }, "atelier-vera");
      expect(listing.ok).toBe(true);
      if (!listing.ok) return;
      expect(listing.fallback).toBe(true);
      expect(listing.data.title).toBe("Atelier Vera");
      const urls = listing.data.items.map((item) => item.url);
      expect(urls).toContain("/products/loafer");
      expect(urls).not.toContain("/products/linen-shirt");
    });

    it("still reaches the error path for a genuine outage the showcase cannot answer", async () => {
      vi.spyOn(await import("@/lib/catalog/client"), "catalogClient")
        .mockReturnValue({
          listProducts: async () => ({ ok: false as const, kind: "unavailable" as const, status: 0, code: "NETWORK_ERROR", message: "down" }),
          getFacets: async () => ({ ok: false as const, kind: "unavailable" as const, status: 0, code: "NETWORK_ERROR", message: "down" }),
          listCategories: async () => ({ ok: false as const, kind: "unavailable" as const, status: 0, code: "NETWORK_ERROR", message: "down" }),
          listBrands: async () => ({ ok: false as const, kind: "unavailable" as const, status: 0, code: "NETWORK_ERROR", message: "down" }),
        } as unknown as ReturnType<typeof realClient>);
      const listing = await loadListingPage({});
      vi.restoreAllMocks();

      expect(listing.ok).toBe(false);
      if (listing.ok) return;
      expect(listing.kind).toBe("unavailable");
      expect(listing.scope).toBe("products");
    });
  });
});