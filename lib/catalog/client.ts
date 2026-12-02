/**
 * Catalog client — sf-051
 * (catalog-svc `products.controller.ts`, read from source)
 *
 * Server-only: imported by server components, never by an island (AGENTS.md §2
 * — islands talk to `app/api/**`). Every method is a path plus a schema; the
 * transport owns the URL, the budget, and the failure mapping.
 *
 * Two decisions baked in here:
 *
 * 1. **`status: "active"` is not a parameter.** Pages must not be able to ask
 *    for drafts or archived rows: a `?status=draft` leaking into a listing is a
 *    silent catalog leak with no error to notice. Admin surfaces are a different
 *    app and a different client.
 * 2. **`revalidate: 60`** — the same number for every read. Catalog data is
 *    public and changes slowly; time-based revalidation is honest until
 *    catalog-svc can invalidate a tag (sf-061), and an unused tag would only be
 *    decoration.
 */

import { catalogTag } from "@/lib/cms/tags";
import { createServiceClient } from "@/lib/http/client";
import { resilientClient, type FallbackRequest } from "@/lib/http/resilient";
import {
  demoBrandListResponse,
  demoBrandResponse,
  demoCanServeIds,
  demoCategoryListResponse,
  demoCategoryResponse,
  demoProductListResponse,
  demoProductResponse,
  DEMO_FACETS,
  parseIdList,
} from "@/lib/fallback/demoCatalog";
import type { Perform, ServiceResult } from "@/lib/http/result";
import {
  badgeListResponseSchema,
  type CatalogBadge,
  brandListResponseSchema,
  brandResponseSchema,
  categoryListResponseSchema,
  categoryResponseSchema,
  productFacetsSchema,
  productListResponseSchema,
  productResponseSchema,
  type CatalogBrand,
  type CatalogCategory,
  type CatalogSort,
  type ProductFacets,
  type ProductDetailDto,
  type ProductListItemDto,
} from "@/lib/catalog/schemas";

export const CATALOG_REVALIDATE_SECONDS = 60;

/** Anything catalog can filter on. `status` is deliberately absent. */
export interface CatalogQuery {
  limit?: number;
  cursor?: string;
  categoryId?: string;
  brandId?: string;
  q?: string;
  sort?: CatalogSort;
  minPrice?: number;
  maxPrice?: number;
  tags?: string[];
  discounted?: boolean;
  /**
   * Manual curation (sf-060 "Most Popular"): fetch exactly these products,
   * in this order, as long as they are active. Sent as a comma-joined list;
   * catalog-svc splits it and pins the row order with `array_position`.
   */
  ids?: string[];
}

export interface CatalogPage {
  items: ProductListItemDto[];
  nextCursor: string | null;
}

export interface CatalogClient {
  listProducts(query?: CatalogQuery): Promise<ServiceResult<CatalogPage>>;
  getFacets(filter?: {
    categoryId?: string;
    brandId?: string;
  }): Promise<ServiceResult<ProductFacets>>;
  getProduct(slug: string): Promise<ServiceResult<ProductDetailDto>>;
  getProductById(id: string): Promise<ServiceResult<ProductDetailDto>>;
  listCategories(): Promise<ServiceResult<CatalogCategory[]>>;
  getCategory(slug: string): Promise<ServiceResult<CatalogCategory>>;
  listBrands(): Promise<ServiceResult<CatalogBrand[]>>;
  getBrand(slug: string): Promise<ServiceResult<CatalogBrand>>;
  /** Active badges only; powers the resolved storefront config envelope. */
  listPublicBadges(): Promise<ServiceResult<CatalogBadge[]>>;
}

const BASE = "/api/v1/catalog";

export function createCatalogClient(perform: Perform): CatalogClient {
  const cache = { revalidate: CATALOG_REVALIDATE_SECONDS } as const;
  /**
   * sf-061: a product edit calls POST /api/revalidate with `catalog:products`
   * (or a precise `catalog:product:<id>`). Tagging the reads is what makes that
   * webhook drop the PDP and the listing in one propagation; without it the
   * 60-second window would keep serving the old product.
   */
  const tagged = (tags: string[]) => ({ revalidate: CATALOG_REVALIDATE_SECONDS, tags });

  /**
   * Transform a successful result while preserving the `fallback` marker.
   * Each method reshapes its payload, and that reshape must not erase the one
   * signal a caller relies on to know the data is a substitute.
   */
  function relay<A, B>(
    result: ServiceResult<A>,
    map: (data: A) => B,
  ): ServiceResult<B> {
    if (!result.ok) return result;
    return result.fallback === true
      ? { ok: true, data: map(result.data), fallback: true }
      : { ok: true, data: map(result.data) };
  }

  return {
    async listProducts(query = {}) {
      const result = await perform({
        path: `${BASE}/products`,
        query: {
          status: "active",
          limit: query.limit,
          cursor: query.cursor,
          categoryId: query.categoryId,
          brandId: query.brandId,
          q: query.q,
          sort: query.sort,
          minPrice: query.minPrice,
          maxPrice: query.maxPrice,
          tags: query.tags?.length ? query.tags.join(",") : undefined,
          discounted: query.discounted ? "true" : undefined,
          ids: query.ids?.length ? query.ids.join(",") : undefined,
        },
        schema: productListResponseSchema,
        cache: tagged([catalogTag.listings, catalogTag.products]),
      });
      // `relay` keeps the fallback flag while transforming the body, so a
      // method that reshapes its data cannot silently erase it.
      return relay(result, (data) => ({
        items: data.data,
        nextCursor: data.nextCursor ?? null,
      }));
    },

    async getFacets(filter = {}) {
      const result = await perform({
        path: `${BASE}/products/facets`,
        query: {
          categoryId: filter.categoryId,
          brandId: filter.brandId,
        },
        schema: productFacetsSchema,
        cache: tagged([catalogTag.listings, catalogTag.products]),
      });
      return relay(result, (data) => data);
    },

    async getProduct(slug) {
      const result = await perform({
        path: `${BASE}/products/${encodeURIComponent(slug)}`,
        schema: productResponseSchema,
        cache: tagged([catalogTag.product(slug), catalogTag.products]),
      });
      return relay(result, (data) => data.product);
    },

    async getProductById(id) {
      const result = await perform({
        path: `${BASE}/products/id/${encodeURIComponent(id)}`,
        schema: productResponseSchema,
        cache: tagged([catalogTag.product(id), catalogTag.products]),
      });
      return relay(result, (data) => data.product);
    },

    async listCategories() {
      const result = await perform({
        path: `${BASE}/categories`,
        schema: categoryListResponseSchema,
        cache,
      });
      return relay(result, (data) => data.data);
    },

    async getCategory(slug) {
      const result = await perform({
        path: `${BASE}/categories/${encodeURIComponent(slug)}`,
        schema: categoryResponseSchema,
        cache,
      });
      return relay(result, (data) => data.category);
    },

    async listBrands() {
      const result = await perform({
        path: `${BASE}/brands`,
        schema: brandListResponseSchema,
        cache,
      });
      return relay(result, (data) => data.data);
    },

    async getBrand(slug) {
      const result = await perform({
        path: `${BASE}/brands/${encodeURIComponent(slug)}`,
        schema: brandResponseSchema,
        cache,
      });
      return relay(result, (data) => data.brand);
    },

    async listPublicBadges() {
      const result = await perform({
        path: `${BASE}/badges`,
        query: { activeOnly: "true" },
        schema: badgeListResponseSchema,
        cache,
      });
      return relay(result, (data) => data.data);
    },
  };
}

/**
 * The offline answers, keyed by request. Exported so a test can drive the real
 * rules through `resilientClient` without a network: the ids rule in particular
 * is a decision about what may be substituted, not a detail of the transport.
 */
export function catalogFallbacks(): Record<string, (request: FallbackRequest) => unknown> {
  return {
    products: (request) => readFallback(request, "products", {
      list: () => {
        const ids = parseIdList(request.query?.ids);
        // An id-named read (cart hydration, compare, wishlist) is answered
        // only when the showcase carries every id: a partial answer drops
        // the rest, and a demo id must never reach a real cart.
        if (ids !== null && !demoCanServeIds(ids)) return null;
        return demoProductListResponse({
          ...(ids ? { ids } : {}),
          limit: Number(request.query?.limit) || undefined,
          q: String(request.query?.q ?? ""),
        });
      },
      detail: (slug) => demoProductResponse(slug),
    }),
    categories: (request) => readFallback(request, "categories", {
      list: demoCategoryListResponse,
      detail: (slug) => demoCategoryResponse(slug),
    }),
    brands: (request) => readFallback(request, "brands", {
      list: demoBrandListResponse,
      detail: (slug) => demoBrandResponse(slug),
    }),
    facets: () => DEMO_FACETS,
    // Badges are store chrome, not catalogue rows: an outage leaves them out
    // rather than inventing a promotion face that was never configured.
    badges: () => ({ data: [] }),
  };
}

/**
 * The wired client.
 *
 * Deliberately *not* memoised: `createServiceClient` resolves the base URL and
 * the timeout when it is constructed, so caching the client would freeze the
 * first `CATALOG_SVC_URL` it ever saw. Constructing per call is two object
 * allocations and keeps the registry's "read at call time" promise honest.
 */
export function catalogClient(): CatalogClient {
  return createCatalogClient(
    resilientClient(createServiceClient("catalog"), "catalog", catalogFallbacks()),
  );
}

/**
 * `/products` and `/products/:slug` resolve to one method key, so the fallback
 * has to tell a list read from a detail read by the request itself: the segment
 * after the resource name is the slug.
 */
function readFallback(
  request: FallbackRequest,
  resource: string,
  shapes: { list: () => unknown; detail: (slug: string) => unknown },
): unknown {
  const segments = request.path.split("/").filter(Boolean);
  const last = segments.at(-1) ?? "";
  return last === resource ? shapes.list() : shapes.detail(decodeURIComponent(last));
}
