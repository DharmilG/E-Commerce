import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { createOutboxModule } from '@ecom/messaging/nest/outbox';
import { AuthModule } from '../auth/auth.module.js';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter.js';
import { getPool } from '../db/pool.js';
import { RedisModule } from '../redis/redis.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { CartOutbox } from '../outbox/cart-outbox.js';
import { CartMergeService } from './cart-merge.service.js';
import { CartController } from './cart.controller.js';
import { CatalogMetrics } from './catalog-metrics.js';
import { CatalogMetricsController } from './catalog-metrics.controller.js';
import { CartRepository } from './cart.repository.js';
import { CartService } from './cart.service.js';
import { CATALOG_CLIENT } from './catalog.client.js';
import { HttpCatalogClient } from './http-catalog.client.js';
import { IdempotencyInterceptor } from './idempotency.interceptor.js';
import { IdempotencyService } from './idempotency.service.js';

@Module({
  imports: [
    AuthModule,
    RedisModule,
    SettingsModule,
    // Everything the outbox needs (claim SQL, leases, retries, envelope) lives
    // in the package; cart-svc only names its schema and producer.
    createOutboxModule({
      schema: 'cart',
      producer: 'cart-svc',
      clientId: 'cart-svc',
      pool: getPool,
    }),
  ],
  controllers: [CartController, CatalogMetricsController],
  // `CartRepository` goes out too: the `order.created` consumer has to convert
  // a cart inside the transaction its own idempotency claim opened.
  exports: [CartService, CartRepository],
  providers: [
    CartService,
    CatalogMetrics,
    CartMergeService,
    CartRepository,
    CartOutbox,
    IdempotencyService,
    IdempotencyInterceptor,
    {
      provide: CATALOG_CLIENT,
      // The cart snapshots name and price at add time, so this is the write
      // path that decides what the customer is quoted. It has to be the real
      // catalog; the fixture lives in catalog.fixture.ts for suites only.
      useClass: HttpCatalogClient,
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
  ],
})
export class CartModule {}
