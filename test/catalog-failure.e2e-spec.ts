import {
  INestApplication,
  ServiceUnavailableException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { CATALOG_CLIENT } from './../src/cart/catalog.client.js';
import type { CatalogClient } from './../src/cart/catalog.client.js';
import { closePool, getPool } from './../src/db/pool.js';
import { RedisService } from './../src/redis/redis.service.js';

if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile();
}

const SESSION_ID = `guest-catalog-down-${randomUUID()}`;
const RUN_ID = randomUUID().slice(0, 8);

/** Exactly what `HttpCatalogClient` throws when catalog cannot be reached. */
const unavailableCatalog: CatalogClient = {
  getProduct: async () => {
    throw new ServiceUnavailableException({
      code: 'CATALOG_UNAVAILABLE',
      message: 'Catalog service could not be reached',
    });
  },
};

const PRODUCT = {
  productId: '0190a8b0-0000-7000-8000-000000000101',
  variantId: '0190a8b0-0000-7000-8000-000000000201',
  qty: 1,
};

/**
 * `RedisService` runs with `enableOfflineQueue: false`, so the very first
 * command on a cold client rejects and the idempotency interceptor answers
 * 503 SERVICE_UNAVAILABLE — which would mask the catalog failure this suite
 * exists to assert. Wait until the connection can take a command.
 */
async function warmRedis(app: INestApplication): Promise<void> {
  const redis = app.get(RedisService);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      await redis.set('cart:catalog-failure:warm', '1', 30);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error('Redis never became reachable');
}

describe('Add to cart with catalog down (e2e)', () => {
  let app: INestApplication<App>;
  let pool: Pool;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CATALOG_CLIENT)
      .useValue(unavailableCatalog)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('/api/v1', {
      exclude: ['health', 'health/ready'],
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
      }),
    );
    await app.init();
    await warmRedis(app);

    pool = getPool();
  });

  afterAll(async () => {
    if (pool) {
      await pool.query(
        `DELETE FROM cart.carts WHERE session_id = $1`,
        [SESSION_ID],
      );
    }

    if (app) {
      await app.close();
    }
    await closePool();
  });

  it('answers 503 CATALOG_UNAVAILABLE instead of a fake snapshot', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('x-session-id', SESSION_ID)
      .set('x-idempotency-key', `catalog-down-${RUN_ID}`)
      .send(PRODUCT)
      .expect(503);

    expect(response.body.error.code).toBe('CATALOG_UNAVAILABLE');
    expect(response.body.requestId).toBeTruthy();
    expect(response.body.timestamp).toBeTruthy();
  });

  it('never leaks the upstream reason to the browser', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('x-session-id', SESSION_ID)
      .set('x-idempotency-key', `catalog-down-leak-${RUN_ID}`)
      .send(PRODUCT)
      .expect(503);

    const body = JSON.stringify(response.body);
    expect(body).not.toContain('catalog.test');
    expect(body).not.toContain('HTTP');
    expect(body).not.toContain('localhost');
  });

  it('writes neither a cart, a line nor an outbox row', async () => {
    const carts = await pool.query<{ id: string }>(
      `SELECT id FROM cart.carts WHERE session_id = $1`,
      [SESSION_ID],
    );
    expect(carts.rowCount).toBe(0);

    const items = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM cart.cart_items ci
         JOIN cart.carts c ON c.id = ci.cart_id
        WHERE c.session_id = $1`,
      [SESSION_ID],
    );
    expect(items.rows[0]?.count).toBe('0');

    const outbox = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM cart.outbox o
        WHERE o.aggregate_id IN (
                SELECT c.id FROM cart.carts c WHERE c.session_id = $1
              )`,
      [SESSION_ID],
    );
    expect(outbox.rows[0]?.count).toBe('0');
  });
});
