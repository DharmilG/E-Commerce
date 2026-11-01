import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KafkaDlqPublisher } from '@ecom/messaging';
import {
  KafkaEventHandler,
  ProcessedEventsStore,
} from '@ecom/messaging/nest';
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
      useFactory: (dlq: KafkaDlqPublisher) =>
        new KafkaEventHandler({
          dlq,
          logger: new NestRelayLogger(new Logger('KafkaConsumer')),
        }),
      inject: [KafkaDlqPublisher],
    },
    OrderCreatedHandler,
    ConsumerRuntime,
  ],
  exports: [KafkaEventHandler, OrderCreatedHandler],
})
export class EventsModule {}
