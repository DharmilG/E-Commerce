/**
 * Listing page loader — sf-054
 *
 * The one place that turns an untrusted query string into everything the
 * listing needs: resolved filters, one catalog page, facet values, and the
 * category breadcrumb. The RSC route and the catalog BFF both call it, so slug
 * resolution, mapping and the skip rules are never written twice.
 */

import { catalogClient } from "@/lib/catalog/client";
import { DEMO_BRANDS, DEMO_CATEGORIES, DEMO_FACETS, DEMO_PRODUCTS } from "@/lib/fallback/demoCatalog";
import { isFallbackResult } from "@/lib/resilience/withFallback";
import {
  buildCategoryBreadcrumb,
  buildCategoryTree,
  categoryPath,
  type CategoryNode,
} from "@/lib/catalog/facets";
import { buildListingQuery, parseListingParams, type SearchParamValue } from "@/lib/catalog/listing";
import type { CatalogBrand, CatalogSort } from "@/lib/catalog/schemas";
import { fromCatalogList } from "@/lib/commerce/fromCatalog";
import type { ProductCardData } from "@/lib/commerce/productCard";
import type { BreadcrumbItem } from "@/lib/shell/pageHeader";

export interface ListingFacets {
  categories: CategoryNode[];
  brands: CatalogBrand[];
  tags: string[];
  minPrice: number | null;
  maxPrice: number | null;
}

export interface ListingPageData {
  title: string;
  categoryId?: string;
  brandId?: string;
  categorySlug?: string;
  brandSlug?: string;
  tags?: string[];
  discounted?: boolean;
  sort?: CatalogSort;
  q?: string;
  items: ProductCardData[];
  nextCursor: string | null;
  facets: ListingFacets;
  breadcrumb: BreadcrumbItem[];
}

export type ListingLoadResult =
  | { ok: true; data: ListingPageData; fallback?: boolean }
  | {
      ok: false;
      kind: "not-found" | "unavailable";
      scope: "category" | "brand" | "products";
      slug?: string;
      retry: string;
    };

export function searchParamsToRecord(
  searchParams: URLSearchParams,
): Record<string, SearchParamValue> {
  const out: Record<string, SearchParamValue> = {};
  for (const key of new Set(searchParams.keys())) {
    const all = searchParams.getAll(key);
    out[key] = all.length > 1 ? all : all[0];
  }
  return out;
}

/**
 * The offline listing: same shape the live path returns, drawn from the demo
 * catalogue. A dead catalog must not blank the grid, so the rail and the grid
 * both render from committed assets — and the filter the shopper picked still
 * applies, because a listing that ignored `?category=` would be a different
 * listing from the one they asked for.
 */
function demoListingData(parsed: ReturnType<typeof parseListingParams>): ListingPageData {
  const category = parsed.categorySlug === undefined
    ? undefined
    : DEMO_CATEGORIES.find((entry) => entry.slug === parsed.categorySlug);
  const brand = parsed.brandSlug === undefined
    ? undefined
    : DEMO_BRANDS.find((entry) => entry.slug === parsed.brandSlug);
  const titles = [category?.name, brand?.name].filter((name) => name != null);
  const rows = DEMO_PRODUCTS.filter((product) =>
    (category === undefined || product.categorySlug === category.slug)
    && (brand === undefined || product.brandSlug === brand.slug),
  );
  const path = [...DEMO_CATEGORIES]
    .filter((entry) => entry.id === category?.id)
    .map((entry) => ({ ...entry, parentId: null }));

  return {
    title: titles.length > 0 ? titles.join(" · ") : "All products",
    ...(category ? { categoryId: category.id, categorySlug: category.slug } : {}),
    ...(brand ? { brandId: brand.id, brandSlug: brand.slug } : {}),
    ...(parsed.tags ? { tags: parsed.tags } : {}),
    ...(parsed.discounted ? { discounted: parsed.discounted } : {}),
    ...(parsed.query.sort ? { sort: parsed.query.sort } : {}),
    ...(parsed.query.q ? { q: parsed.query.q } : {}),
    items: fromCatalogList(rows),
    nextCursor: null,
    facets: {
      categories: buildCategoryTree([...DEMO_CATEGORIES]),
      brands: [...DEMO_BRANDS],
      tags: [...DEMO_FACETS.tags],
      minPrice: DEMO_FACETS.minPrice ?? null,
      maxPrice: DEMO_FACETS.maxPrice ?? null,
    },
    breadcrumb: category === undefined
      ? [{ label: "Home", href: "/" }, { label: "Products" }]
      : buildCategoryBreadcrumb(categoryPath(buildCategoryTree(path), category.id)),
  };
}

export async function loadListingPage(
  params: Record<string, SearchParamValue>,
): Promise<ListingLoadResult> {
  const parsed = parseListingParams(params);
  const catalog = catalogClient();
  const retry = buildListingQuery({
    categorySlug: parsed.categorySlug,
    brandSlug: parsed.brandSlug,
    q: parsed.query.q,
    sort: parsed.query.sort,
    tags: parsed.tags,
    discounted: parsed.discounted,
    cursor: parsed.query.cursor,
  });

  const titles: string[] = [];
  let categoryId: string | undefined;
  let brandId: string | undefined;

  if (parsed.categorySlug !== undefined) {
    const category = await catalog.getCategory(parsed.categorySlug);
    // Order matters: a substituted read is `ok: true`, so testing `!ok` first
    // makes every fallback branch below unreachable (and dereferences a null
    // demo row). The flag is the branch, not the failure.
    if (isFallbackResult(category)) {
      if (category.data === null) {
        // The offline showcase carries Apparel and Shoes; a slug it does not
        // carry is a 404, exactly as on the PDP — never a substitute.
        return { ok: false, kind: "not-found", scope: "category", slug: parsed.categorySlug, retry };
      }
      return { ok: true, fallback: true, data: demoListingData(parsed) };
    }
    if (!category.ok) {
      return category.kind === "not-found"
        ? { ok: false, kind: "not-found", scope: "category", slug: parsed.categorySlug, retry }
        : { ok: false, kind: "unavailable", scope: "category", slug: parsed.categorySlug, retry };
    }
    categoryId = category.data.id;
    titles.push(category.data.name);
  }

  if (parsed.brandSlug !== undefined) {
    const brand = await catalog.getBrand(parsed.brandSlug);
    if (isFallbackResult(brand)) {
      if (brand.data === null) {
        return { ok: false, kind: "not-found", scope: "brand", slug: parsed.brandSlug, retry };
      }
      return { ok: true, fallback: true, data: demoListingData(parsed) };
    }
    if (!brand.ok) {
      return brand.kind === "not-found"
        ? { ok: false, kind: "not-found", scope: "brand", slug: parsed.brandSlug, retry }
        : { ok: false, kind: "unavailable", scope: "brand", slug: parsed.brandSlug, retry };
    }
    brandId = brand.data.id;
    titles.push(brand.data.name);
  }

  const page = await catalog.listProducts({
    ...parsed.query,
    ...(categoryId ? { categoryId } : {}),
    ...(brandId ? { brandId } : {}),
    ...(parsed.tags && parsed.tags.length > 0 ? { tags: parsed.tags } : {}),
    ...(parsed.discounted ? { discounted: parsed.discounted } : {}),
  });
  // Flag first, failure second: a substituted read is `ok: true`, so the
  // `!ok` guard can never be the path that reaches the demo rows.
  if (isFallbackResult(page)) {
    return { ok: true, fallback: true, data: demoListingData(parsed) };
  }
  if (!page.ok) return { ok: false, kind: "unavailable", scope: "products", retry };

  // Facets are a rail, not the page: a dead catalog read here degrades the
  // facet lists to empty but must not blank products already loaded.
  const [categories, brands, facetsResult] = await Promise.all([
    catalog.listCategories(),
    catalog.listBrands(),
    catalog.getFacets({ categoryId, brandId }),
  ]);
  const categoryTree = buildCategoryTree(categories.ok ? categories.data : []);
  const path = categoryPath(categoryTree, categoryId);

  return {
    ok: true,
    data: {
      title: titles.length > 0 ? titles.join(" · ") : "All products",
      ...(categoryId ? { categoryId } : {}),
      ...(brandId ? { brandId } : {}),
      ...(parsed.categorySlug ? { categorySlug: parsed.categorySlug } : {}),
      ...(parsed.brandSlug ? { brandSlug: parsed.brandSlug } : {}),
      ...(parsed.tags ? { tags: parsed.tags } : {}),
      ...(parsed.discounted ? { discounted: parsed.discounted } : {}),
      ...(parsed.query.sort ? { sort: parsed.query.sort } : {}),
      ...(parsed.query.q ? { q: parsed.query.q } : {}),
      items: fromCatalogList(page.data.items),
      nextCursor: page.data.nextCursor ?? null,
      facets: {
        categories: categoryTree,
        brands: brands.ok ? brands.data : [],
        tags: facetsResult.ok ? facetsResult.data.tags : [],
        minPrice: facetsResult.ok ? facetsResult.data.minPrice ?? null : null,
        maxPrice: facetsResult.ok ? facetsResult.data.maxPrice ?? null : null,
      },
      breadcrumb: buildCategoryBreadcrumb(path),
    },
  };
}
