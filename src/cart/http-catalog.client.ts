import {
  Inject,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type {
  CatalogClient,
  CatalogProductSnapshot,
} from './catalog.client.js';

/**
 * Add-to-cart is an interactive request: one attempt, fail fast. A retry would
 * double the worst case and the customer can simply click again — with a 503
 * they at least know the price they are adding is the real one.
 */
export const CATALOG_TIMEOUT_MS = 1_500;

/**
 * Test seam. A spec supplies its own fetch through this token so the suite
 * never opens a socket; production leaves it unset and falls back to `fetch`.
 */
export const CATALOG_FETCH = Symbol('CATALOG_FETCH');

export type CatalogFetch = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

/**
 * Catalog's `CatalogProductSnapshot` carries `sku` and `stock` as well; the
 * rows are parsed, not trusted, because a wire change must surface as a 503
 * here rather than as `undefined` inside a cart line. Unknown keys are
 * stripped rather than rejected, so catalog can add fields without a cart
 * release.
 */
const catalogSnapshotSchema = z.object({
  productId: z.string().min(1),
  variantId: z.string().min(1).nullish(),
  productName: z.string().min(1),
  productSlug: z.string().min(1),
  imageUrl: z.string().nullish(),
  variantLabel: z.string().nullish(),
  unitPrice: z.number(),
  effectivePrice: z.number().nullish(),
  available: z.boolean(),
});

const catalogPayloadSchema = z.object({
  data: z.array(catalogSnapshotSchema),
});

@Injectable()
export class HttpCatalogClient implements CatalogClient {
  private readonly logger = new Logger(HttpCatalogClient.name);
  private readonly baseUrl: string;
  private readonly serviceKey: string;
  private readonly fetchFn: CatalogFetch;

  constructor(
    configService: ConfigService,
    @Optional() @Inject(CATALOG_FETCH) fetchFn?: CatalogFetch,
  ) {
    this.baseUrl = (
      configService.get<string>('CATALOG_SVC_URL') ?? 'http://localhost:4020'
    ).replace(/\/+$/, '');
    this.serviceKey =
      configService.get<string>('INTERNAL_SERVICE_KEY') ??
      'dev-internal-service-key-change-in-prod';
    this.fetchFn = fetchFn ?? fetch;
  }

  /**
   * One id per call: a variant line must read back its own snapshot, not the
   * product default, so the variant id wins when there is one. An empty
   * `data` or a row for a different product is `null` — the product does not
   * exist as far as the cart is concerned, and `CartService` turns that into
   * `422 CART_PRODUCT_UNAVAILABLE`.
   */
  async getProduct(
    productId: string,
    variantId: string | null,
  ): Promise<CatalogProductSnapshot | null> {
    const id = variantId ?? productId;
    const url = `${this.baseUrl}/api/v1/catalog/internal/products?ids=${encodeURIComponent(id)}`;

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        headers: { 'x-service-key': this.serviceKey },
        signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
      });
    } catch (error) {
      // Never degrade to `null` here: that would answer 422 "product
      // unavailable" for a product that exists, and the customer would retry
      // into the same lie.
      this.fail(error instanceof Error ? error.message : 'network error');
    }

    if (!response.ok) {
      this.fail(`catalog answered HTTP ${response.status}`);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      this.fail('catalog answered with a non-JSON body');
    }

    const parsed = catalogPayloadSchema.safeParse(body);
    if (!parsed.success) {
      this.fail('catalog answered with a payload the cart cannot read');
    }

    const row = parsed.data.data.find(
      (candidate) => candidate.productId === productId,
    );
    if (!row) {
      return null;
    }

    return {
      productId: row.productId,
      variantId: row.variantId ?? null,
      productName: row.productName,
      productSlug: row.productSlug,
      imageUrl: row.imageUrl ?? null,
      variantLabel: row.variantLabel ?? null,
      // The payable price, not the list price: order-svc re-prices checkout
      // from the same field, so a list-price cart would show one total and
      // charge another.
      unitPrice: Number(row.effectivePrice ?? row.unitPrice),
      available: row.available,
    };
  }

  /**
   * The reason stays in the log. The response body carries only the stable
   * code, so a catalog outage never leaks its URL or status to the browser.
   */
  private fail(detail: string): never {
    this.logger.warn(`CatalogClient getProduct failed: ${detail}`);
    throw new ServiceUnavailableException({
      code: 'CATALOG_UNAVAILABLE',
      message: 'Catalog service could not be reached',
    });
  }
}
