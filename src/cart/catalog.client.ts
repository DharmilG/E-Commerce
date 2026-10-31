export const CATALOG_CLIENT = Symbol('CATALOG_CLIENT');

/**
 * The cart's own snapshot shape. It is deliberately narrower than catalog's
 * `CatalogProductSnapshot`: the cart never reads stock or sku, so the adapter
 * is the only place that knows those fields exist.
 */
export interface CatalogProductSnapshot {
  productId: string;
  variantId: string | null;
  productName: string;
  productSlug: string;
  imageUrl: string | null;
  variantLabel: string | null;
  unitPrice: number;
  available: boolean;
}

export interface CatalogClient {
  getProduct(
    productId: string,
    variantId: string | null,
  ): Promise<CatalogProductSnapshot | null>;
}
