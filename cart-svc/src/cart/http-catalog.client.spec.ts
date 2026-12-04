import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { CatalogMetrics } from './catalog-metrics.js';
import type { CatalogFetch } from './http-catalog.client.js';
import {
  CATALOG_TIMEOUT_MS,
  HttpCatalogClient as Client,
} from './http-catalog.client.js';

const PRODUCT_ID = '0190a8b0-0000-7000-8000-000000000101';
const VARIANT_ID = '0190a8b0-0000-7000-8000-000000000201';
const SERVICE_KEY = 'service-key-1234567890';

function catalogRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    productId: PRODUCT_ID,
    variantId: VARIANT_ID,
    productName: 'Fixture Tee',
    productSlug: 'fixture-tee',
    sku: 'FIX-TEE-BLK-M',
    imageUrl: '/images/fixture-tee.jpg',
    variantLabel: 'Black / M',
    unitPrice: 89.99,
    effectivePrice: 79.99,
    stock: 4,
    available: true,
    ...overrides,
  };
}

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('HttpCatalogClient', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let warn: ReturnType<typeof vi.spyOn>;
  let metrics: CatalogMetrics;
  let client: Client;

  beforeEach(() => {
    metrics = new CatalogMetrics();
    fetchMock = vi.fn();
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    client = new Client(
      {
        get: (key: string) =>
          ({
            CATALOG_SVC_URL: 'http://catalog.test',
            INTERNAL_SERVICE_KEY: SERVICE_KEY,
          })[key],
      } as unknown as ConfigService,
      metrics,
      fetchMock as unknown as CatalogFetch,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function expectUnavailable(error: unknown): void {
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getStatus()).toBe(503);
    expect((error as ServiceUnavailableException).getResponse()).toMatchObject({
      code: 'CATALOG_UNAVAILABLE',
      message: 'Catalog service could not be reached',
    });
  }

  it('queries the internal products route by variant id with the service key', async () => {
    fetchMock.mockResolvedValue(response({ data: [catalogRow()] }));

    await client.getProduct(PRODUCT_ID, VARIANT_ID);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      `http://catalog.test/api/v1/catalog/internal/products?ids=${VARIANT_ID}`,
    );
    expect(init).toMatchObject({ headers: { 'x-service-key': SERVICE_KEY } });
    // A hung catalog must not hold the add-to-cart request open.
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(CATALOG_TIMEOUT_MS).toBe(1_500);
  });

  it('falls back to the product id when the line has no variant', async () => {
    fetchMock.mockResolvedValue(
      response({ data: [catalogRow({ variantId: null })] }),
    );

    await client.getProduct(PRODUCT_ID, null);

    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe(
      `http://catalog.test/api/v1/catalog/internal/products?ids=${PRODUCT_ID}`,
    );
  });

  it('snapshots the payable price, not the list price', async () => {
    fetchMock.mockResolvedValue(response({ data: [catalogRow()] }));

    const snapshot = await client.getProduct(PRODUCT_ID, VARIANT_ID);

    expect(snapshot?.unitPrice).toBe(79.99);
  });

  it('uses the list price when the catalogue has no effective price', async () => {
    fetchMock.mockResolvedValue(
      response({ data: [catalogRow({ effectivePrice: null })] }),
    );

    const snapshot = await client.getProduct(PRODUCT_ID, VARIANT_ID);

    expect(snapshot?.unitPrice).toBe(89.99);
  });

  it('drops the catalogue-only fields from the cart snapshot', async () => {
    fetchMock.mockResolvedValue(response({ data: [catalogRow()] }));

    const snapshot = await client.getProduct(PRODUCT_ID, VARIANT_ID);

    expect(snapshot).toEqual({
      productId: PRODUCT_ID,
      variantId: VARIANT_ID,
      productName: 'Fixture Tee',
      productSlug: 'fixture-tee',
      imageUrl: '/images/fixture-tee.jpg',
      variantLabel: 'Black / M',
      unitPrice: 79.99,
      available: true,
    });
    expect(snapshot).not.toHaveProperty('sku');
    expect(snapshot).not.toHaveProperty('stock');
  });

  it('returns the row even when it is unavailable, so the service answers 422', async () => {
    fetchMock.mockResolvedValue(
      response({ data: [catalogRow({ available: false })] }),
    );

    const snapshot = await client.getProduct(PRODUCT_ID, VARIANT_ID);

    expect(snapshot?.available).toBe(false);
  });

  it('returns null when the response holds no row for the product', async () => {
    fetchMock.mockResolvedValue(response({ data: [] }));

    await expect(client.getProduct(PRODUCT_ID, VARIANT_ID)).resolves.toBeNull();
  });

  it('returns null when the row belongs to a different product', async () => {
    fetchMock.mockResolvedValue(
      response({
        data: [catalogRow({ productId: '0190a8b0-0000-7000-8000-000000000999' })],
      }),
    );

    await expect(client.getProduct(PRODUCT_ID, VARIANT_ID)).resolves.toBeNull();
  });

  it('answers 503 CATALOG_UNAVAILABLE when catalog replies 5xx', async () => {
    fetchMock.mockResolvedValue(response({ error: 'boom' }, 502));

    const error = await client.getProduct(PRODUCT_ID, VARIANT_ID).catch((e) => e);

    expectUnavailable(error);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('catalog answered HTTP 502'),
    );
  });

  it('answers 503 CATALOG_UNAVAILABLE when the request aborts', async () => {
    fetchMock.mockRejectedValue(
      new DOMException('The operation was aborted', 'AbortError'),
    );

    const error = await client.getProduct(PRODUCT_ID, VARIANT_ID).catch((e) => e);

    expectUnavailable(error);
    expect(metrics.snapshot()).toEqual({ catalogUnavailable: 1 });
  });

  it('counts each failed add exactly once and ignores successful reads', async () => {
    fetchMock.mockRejectedValueOnce(
      new DOMException('The operation was aborted', 'AbortError'),
    );
    await client.getProduct(PRODUCT_ID, VARIANT_ID).catch(() => undefined);
    expect(metrics.snapshot()).toEqual({ catalogUnavailable: 1 });

    fetchMock.mockResolvedValueOnce(response({ data: [catalogRow()] }));
    await client.getProduct(PRODUCT_ID, VARIANT_ID);
    expect(metrics.snapshot()).toEqual({ catalogUnavailable: 1 });
  });

  it('answers 503 CATALOG_UNAVAILABLE when the body is not JSON', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    } as unknown as Response);

    const error = await client.getProduct(PRODUCT_ID, VARIANT_ID).catch((e) => e);

    expectUnavailable(error);
  });

  it('answers 503 CATALOG_UNAVAILABLE when a row fails the shape check', async () => {
    fetchMock.mockResolvedValue(
      response({ data: [catalogRow({ unitPrice: 'expensive' })] }),
    );

    const error = await client.getProduct(PRODUCT_ID, VARIANT_ID).catch((e) => e);

    expectUnavailable(error);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('payload the cart cannot read'),
    );
  });
});
