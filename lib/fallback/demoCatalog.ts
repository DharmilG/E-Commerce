/**
 * Demo catalogue — sf-110.
 *
 * What a shopper sees when catalog-svc is down. Every image is a committed file
 * under `public/media/seed/`, every price is the real demo-manifest number, and
 * every shape is the response shape the client unwraps (`{ data }`,
 * `{ product }`, `{ category }`), so the grid and the PDP render exactly as they
 * do against the live service — including the cover image, the brand line and
 * the filter rail.
 *
 * This is deliberately silent (no chip, no banner): a dead catalogue is an
 * operations fact, not a shopper problem. It is observable instead through the
 * `fallback: true` flag on the result, which is what disables cart mutations.
 */

import type {
  CatalogBrand,
  CatalogCategory,
  ProductDetailDto,
  ProductFacets,
  ProductListItemDto,
} from "@/lib/catalog/schemas";
import { catalogTag } from "@/lib/cms/tags";

/** Denormalised on the row the way catalog-svc denormalises it. */
const APPAREL = {
  categoryId: "demo-cat-1",
  categoryName: "Apparel",
  categorySlug: "apparel",
} as const;

const SHOES = {
  categoryId: "demo-cat-2",
  categoryName: "Shoes",
  categorySlug: "shoes",
} as const;

const NEXT7 = { brandId: "demo-brand-1", brandName: "Next.7 Studio", brandSlug: "next7-studio" } as const;
const FIELDNOTES = { brandId: "demo-brand-2", brandName: "Fieldnotes", brandSlug: "fieldnotes" } as const;

function item(
  slug: string,
  name: string,
  price: number,
  compare: number | null,
  image: string,
  category: typeof APPAREL | typeof SHOES,
  brand: typeof NEXT7 | typeof FIELDNOTES,
  tags: string[] = ["new"],
): ProductListItemDto {
  return {
    id: `demo-${slug}`,
    slug,
    name,
    status: "active" as const,
    price,
    compareAtPrice: compare,
    // Both the denormalised cover and the full row: the card reads the cover,
    // the PDP reads the row, exactly as it does for a live row.
    primaryImageUrl: image,
    images: [{ url: image, alt: name, isPrimary: true, sortOrder: 0 }],
    ...category,
    ...brand,
    tags,
    stock: 12,
  };
}

/** Same count and mix as the seeded storefront, drawn from committed assets. */
export const DEMO_PRODUCTS: readonly ProductListItemDto[] = [
  item("linen-shirt", "Everyday Linen Shirt", 680, 850, "/media/seed/products/linen-shirt.png", APPAREL, NEXT7),
  item("merino-crew", "Merino Crew Sweater", 1290, null, "/media/seed/products/merino-crew.png", APPAREL, FIELDNOTES),
  item("denim-jacket", "Selvedge Denim Jacket", 2450, 2990, "/media/seed/products/denim-jacket.png", APPAREL, NEXT7, ["sale"]),
  item("chino", "Pleated Chino", 890, null, "/media/seed/products/chino.png", APPAREL, NEXT7),
  item("runner", "Trail Runner", 1560, 1890, "/media/seed/products/runner.png", SHOES, NEXT7, ["sale"]),
  item("loafer", "Suede Loafer", 1190, null, "/media/seed/products/loafer.png", SHOES, FIELDNOTES),
  item("chelsea-boot", "Chelsea Boot", 1880, 2250, "/media/seed/products/chelsea-boot.png", SHOES, FIELDNOTES),
];

export const DEMO_BRANDS: readonly CatalogBrand[] = [
  { id: "demo-brand-1", name: "Next.7 Studio", slug: "next7-studio", status: "active" as const },
  { id: "demo-brand-2", name: "Fieldnotes", slug: "fieldnotes", status: "active" as const },
];

export const DEMO_CATEGORIES: readonly CatalogCategory[] = [
  {
    id: "demo-cat-1",
    name: "Apparel",
    slug: "apparel",
    status: "active" as const,
    description: "Everyday clothes built to last.",
    imageUrl: "/media/seed/categories/apparel.png",
  },
  {
    id: "demo-cat-2",
    name: "Shoes",
    slug: "shoes",
    status: "active" as const,
    description: "Court sneakers, loafers and boots.",
    imageUrl: "/media/seed/categories/shoes.png",
  },
];

/** The facet envelope the rail reads: tags plus the price bounds it clamps to. */
export const DEMO_FACETS: ProductFacets = {
  tags: ["new", "sale"],
  minPrice: 680,
  maxPrice: 2990,
};

export function demoProductList(query: {
  limit?: number;
  q?: string;
  /** Ids (or slugs) the caller named; the rows come back in this order. */
  ids?: readonly string[];
} = {}): {
  items: ProductListItemDto[];
  nextCursor: string | null;
} {
  const needle = query.q?.trim().toLowerCase() ?? "";
  const rows = query.ids === undefined
    ? DEMO_PRODUCTS
    : query.ids.flatMap((id) => DEMO_PRODUCTS.filter((product) => product.id === id || product.slug === id));
  const matched = needle.length === 0
    ? rows
    : rows.filter((product) => product.name.toLowerCase().includes(needle));
  const limit = query.limit ?? matched.length;
  return { items: matched.slice(0, limit), nextCursor: null };
}

/** `GET /catalog/products` — the list envelope `listProducts` unwraps. */
export function demoProductListResponse(query: { limit?: number; q?: string } = {}): {
  data: ProductListItemDto[];
  nextCursor: string | null;
} {
  const page = demoProductList(query);
  return { data: page.items, nextCursor: page.nextCursor };
}

/**
 * Whether the showcase can answer a read that names specific ids (cart
 * hydration, compare, wishlist, recently-viewed).
 *
 * The rule is all-or-nothing, and the reason is the failure mode: a partial
 * answer drops the rows it cannot serve, so a three-item cart would render one
 * item and look like data loss — or worse, price a line the shopper never
 * added. Declining returns the outage to the caller, which shows its own error
 * face; that is the honest read of "some of these rows may still exist".
 *
 * Ids and slugs both match, because `readFallback` hands the last path segment
 * to the detail branch and a cart id is a product id.
 */
export function demoCanServeIds(ids: readonly string[]): boolean {
  return ids.every((id) => DEMO_PRODUCTS.some((product) => product.id === id || product.slug === id));
}

/** The `ids` query the client sends is comma-joined; `null` means "not asked". */
export function parseIdList(raw: unknown): string[] | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const ids = raw.split(",").map((id) => id.trim()).filter((id) => id.length > 0);
  return ids.length > 0 ? ids : null;
}

/**
 * `GET /catalog/products/:slug` — a slug the offline showcase does not carry is
 * a 404 for `getProduct`, not a substitute: a shopper who asked for one product
 * must never be shown a different one.
 */
export function demoProductResponse(slug: string): { product: ProductDetailDto | null } {
  return { product: demoProductDetail(slug) };
}

export function demoProductDetail(slug: string): ProductDetailDto | null {
  const product = DEMO_PRODUCTS.find((candidate) => candidate.slug === slug);
  if (product === undefined) return null;
  return {
    ...product,
    shortDescription: "Offline showcase row — the product service is unavailable.",
    description:
      "This catalogue is being served from our offline showcase while the product service is unavailable.",
    images: [{ url: product.primaryImageUrl ?? "", alt: product.name }],
    // Every field the PDP reads unconditionally: a missing one would be a
    // `TypeError` on a page that is supposed to be the healthy one.
    options: [],
    variants: [],
    category: DEMO_CATEGORIES.find((entry) => entry.id === product.categoryId) ?? DEMO_CATEGORIES[0],
    brand: DEMO_BRANDS.find((entry) => entry.id === product.brandId) ?? DEMO_BRANDS[0],
    reviews: { average: 0, count: 0 },
    tags: [catalogTag.products],
  } as unknown as ProductDetailDto;
}

/** `GET /catalog/categories` and `/catalog/categories/:slug`. */
export const demoCategoryListResponse = (): { data: CatalogCategory[] } => ({
  data: [...DEMO_CATEGORIES],
});

export function demoCategoryResponse(slug: string): { category: CatalogCategory | null } {
  return { category: DEMO_CATEGORIES.find((entry) => entry.slug === slug) ?? null };
}

/** `GET /catalog/brands` and `/catalog/brands/:slug`. */
export const demoBrandListResponse = (): { data: CatalogBrand[] } => ({
  data: [...DEMO_BRANDS],
});

export function demoBrandResponse(slug: string): { brand: CatalogBrand | null } {
  return { brand: DEMO_BRANDS.find((entry) => entry.slug === slug) ?? null };
}