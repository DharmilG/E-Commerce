import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KafkaDlqPublisher } from '@ecom/messaging';
import {
  KafkaEventHandler,
  ProcessedEventsStore,
  type KafkaEventHandlerOptions,
} from '@ecom/messaging/nest/consumer';
import { CartModule } from '../cart/cart.module.js';
import { CartConsumerController } from './cart-consumer.controller.js';
import {
  CONSUMER_GROUP_ID,
  ConsumerRuntime,
  NestRelayLogger,
  kafkaBrokers,
} from './consumer-runtime.js';
import { OrderCreatedHandler } from './order-created.handler.js';

/**
 * The default 1/2/4/8/16s ladder sleeps 31s — longer than the 45s broker session
 * once handler work is counted, so an evicted member can neither dead-letter nor
 * commit and replays the record forever. At 20s the ladder truncates to 1/2/4/8s:
 * five attempts over 15s of sleeps, leaving the rest of the session for the work.
 */
export const RETRY_BUDGET_MS = 20_000;

/** Shared by the Nest provider and the ladder regression test. */
export function createOrderCreatedHandler(
  dlq: KafkaDlqPublisher,
  overrides: Partial<KafkaEventHandlerOptions> = {},
): KafkaEventHandler {
  return new KafkaEventHandler({
    dlq,
    logger: new NestRelayLogger(new Logger('KafkaConsumer')),
    retryBudgetMs: RETRY_BUDGET_MS,
    ...overrides,
  });
}

/**
 * The `order.created` pipeline: one controller (the Kafka route), one protocol
 * handler, one idempotency store.
 *
 * Every provider here is constructed lazily by the package — no connection is
 * opened until the consumer starts or a record has to be dead-lettered — so
 * building this module in a test touches no broker.
 */
@Module({
  imports: [CartModule],
  controllers: [CartConsumerController],
  providers: [
    {
      provide: ProcessedEventsStore,
      // Only the DDL is cart-svc's (db/004); the claim itself is shared.
      useFactory: () => new ProcessedEventsStore({ schema: 'cart' }),
    },
    {
      provide: KafkaDlqPublisher,
      useFactory: (config: ConfigService) =>
        new KafkaDlqPublisher({
          brokers: kafkaBrokers(config),
          clientId: `${CONSUMER_GROUP_ID}-dlq`,
        }),
      inject: [ConfigService],
    },
    {
      provide: KafkaEventHandler,
      useFactory: (dlq: KafkaDlqPublisher) => createOrderCreatedHandler(dlq),
      inject: [KafkaDlqPublisher],
    },
    OrderCreatedHandler,
    ConsumerRuntime,
  ],
  exports: [KafkaEventHandler, OrderCreatedHandler],
})
export class EventsModule {}
