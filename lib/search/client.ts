import { createServiceClient } from "@/lib/http/client";
import { resilientClient } from "@/lib/http/resilient";
import type { Perform, ServiceResult } from "@/lib/http/result";
import { searchSuggestResponseSchema, type SearchSuggestResponse } from "@ecom/contracts";
import { DEMO_BLOGS } from "@/lib/fallback/demoCms";
import { DEMO_CATEGORIES, DEMO_PRODUCTS } from "@/lib/fallback/demoCatalog";
import { trendingResponseSchema, type TrendingResponse } from "./trendingModel";

export interface SearchClient {
  suggest(q: string, limit?: number): Promise<ServiceResult<SearchSuggestResponse>>;
  /** srch-006: internal trending, service key attached only here (server-side). */
  trending(limit?: number): Promise<ServiceResult<TrendingResponse>>;
}

const BASE = "/api/v1/search";

export function createSearchClient(perform: Perform): SearchClient {
  return {
    suggest(q, limit = 8) {
      return perform({
        method: "GET",
        path: `${BASE}/suggest`,
        query: { q, limit },
        schema: searchSuggestResponseSchema,
        cache: "no-store",
      });
    },

    trending(limit = 8) {
      const key = process.env.INTERNAL_SERVICE_KEY?.trim();
      // Fail closed: no key means no call, never an unauthenticated upstream
      // request that could look like a broken contract to search-svc.
      if (!key) {
        return Promise.resolve({
          ok: false as const,
          kind: "unavailable" as const,
          status: 0,
          code: "SERVICE_KEY_MISSING",
          message: "Internal service key is not configured",
        });
      }
      return perform({
        method: "GET",
        path: `${BASE}/internal/trending`,
        query: { limit },
        headers: { "x-service-key": key },
        schema: trendingResponseSchema,
        cache: "no-store",
      });
    },
  };
}

/**
 * The offline suggest answer: the demo catalogue filtered by the shopper's own
 * query, so the search box still autocompletes while search-svc is down.
 *
 * Scoped to `suggest` and never `trending` — trending is a popularity number,
 * and a demo one would be a fabricated statistic rather than a substitute.
 *
 * Exported so a test can drive the real rule through `resilientClient` rather
 * than a copy of it.
 */
export function searchSuggestFallback(
  request: { query?: Record<string, string | number | boolean | null | undefined> },
): SearchSuggestResponse | null {
  const raw = String(request.query?.q ?? "");
  const q = raw.trim().toLowerCase();
  if (q.length < 2) return null;
  const limit = Number(request.query?.limit) || 8;
  const match = (text: string) => text.toLowerCase().includes(q);

  const products = DEMO_PRODUCTS.filter((product) => match(product.name)).slice(0, limit).map((product) => ({
    id: product.id,
    slug: product.slug,
    name: product.name,
    image: product.primaryImageUrl ?? null,
    price: product.price,
    effectivePrice: product.price,
  }));
  const categories = DEMO_CATEGORIES.filter((category) => match(category.name)).slice(0, limit).map((category) => ({
    id: category.id,
    name: category.name,
    slug: category.slug,
    image: category.imageUrl ?? null,
  }));
  const blogs = DEMO_BLOGS.filter((blog) => match(blog.title)).slice(0, limit).map((blog) => ({
    id: blog.id,
    slug: blog.slug,
    title: blog.title,
    cover: blog.coverUrl ?? null,
  }));

  return { query: raw, categories, products, blogs };
}

export function searchClient(): SearchClient {
  return createSearchClient(
    resilientClient(createServiceClient("search"), "search", {
      suggest: searchSuggestFallback,
    }),
  );
}