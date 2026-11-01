import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DEFAULT_INTERNAL_SERVICE_KEY } from './../src/auth/guards/service-key.guard.js';
import { AppModule } from './../src/app.module.js';
import { CATALOG_CLIENT } from './../src/cart/catalog.client.js';
import { FixtureCatalogClient } from './../src/cart/catalog.fixture.js';
import { closePool } from './../src/db/pool.js';

if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile();
}

const SHOPPER = randomUUID();

/**
 * `ca-009` removed the internal conversion bridge.
 *
 * Checkout used to call `POST /cart/internal/carts/:userId/convert`, which was a
 * non-transactional cross-service write: order-svc could report a confirmed
 * order while the conversion was still in flight. It is now a consumer of
 * `order.created` (see `order-created.e2e-spec.ts`), so the route must be gone
 * — with a service key or without one, the only answer is 404. What this suite
 * asserts is the absence, and nothing else.
 *
 * The cases that used to live here (401 for a missing or wrong key, 400 for a
 * non-uuid id, 204 for a user without a cart, conversion, replay, the next
 * read) went with the route: the idempotency they guarded is now the
 * `cart.processed_events` claim, covered end to end by the consumer suite.
 */
describe('Internal cart conversion route is gone (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CATALOG_CLIENT)
      .useClass(FixtureCatalogClient)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('/api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    await closePool();
  });

  it('answers 404 with and without a service key', async () => {
    const path = `/api/v1/cart/internal/carts/${SHOPPER}/convert`;

    const withKey = await request(app.getHttpServer())
      .post(path)
      .set('x-service-key', DEFAULT_INTERNAL_SERVICE_KEY)
      .expect(404);

    const withoutKey = await request(app.getHttpServer())
      .post(path)
      .expect(404);

    // The guard went with the route, so the two answers are the same 404 and
    // nobody can mistake it for an auth failure.
    expect(withKey.body.error.code).toBe('NOT_FOUND');
    expect(withoutKey.body.error).toEqual(withKey.body.error);
  });
});
