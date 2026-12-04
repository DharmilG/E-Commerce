import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KafkaDlqPublisher, KafkaLagSampler } from '@ecom/messaging';
import { KafkaEventHandler } from '@ecom/messaging/nest/consumer';
import { IndexerModule } from '../indexer/indexer.module.js';
import { ConsumerMetrics } from './consumer-metrics.js';
import {
  CONSUMER_GROUP_ID,
  ConsumerRuntime,
  NestRelayLogger,
  kafkaBrokers,
} from './consumer-runtime.js';
import { ConsumerStatsController } from './consumer-stats.controller.js';
import { InMemoryEventConsumer } from './in-memory-event-consumer.js';
import { translateIndexError } from './index-errors.js';
import { SearchConsumerController } from './search-consumer.controller.js';
import { SEARCH_KAFKA_TOPICS } from './search-topics.js';

/**
 * Ceiling on the total sleep of one record's retries.
 *
 * The consumer's broker session is 45s (`DEFAULT_SESSION_TIMEOUT_MS`), and a
 * member that is still sleeping when it expires is evicted — after which neither
 * the dead letter nor the offset commit is accepted, so the record is redelivered
 * indefinitely. Against 20s the default ladder truncates to 1/2/4/8s: five
 * attempts over 15s of sleeps, with the rest of the session left for the work
 * itself. Transient failures still get retried; a poisoned record is dead-lettered
 * on the first attempt by `translateIndexError` and never walks the ladder at all.
 */
const RETRY_BUDGET_MS = 20_000;

/**
 * The event pipeline: one controller (the Kafka routes), one protocol handler,
 * one set of counters, and the in-memory consumer the test suites drive
 * directly instead of publishing to a broker.
 *
 * Every provider here is constructed lazily by the package — no connection is
 * opened until the consumer actually starts or a record has to be
 * dead-lettered — so building this module in a test touches no broker.
 */
@Module({
  imports: [IndexerModule],
  controllers: [ConsumerStatsController, SearchConsumerController],
  providers: [
    ConsumerMetrics,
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
      useFactory: (dlq: KafkaDlqPublisher, metrics: ConsumerMetrics) =>
        new KafkaEventHandler({
          dlq,
          metrics,
          logger: new NestRelayLogger(new Logger('KafkaConsumer')),
          retryBudgetMs: RETRY_BUDGET_MS,
          translateError: translateIndexError,
        }),
      inject: [KafkaDlqPublisher, ConsumerMetrics],
    },
    {
      provide: KafkaLagSampler,
      // The sampler is measured as the group itself, so the endpoint reports
      // the same lag `kafka-consumer-groups --describe` would.
      useFactory: (config: ConfigService) =>
        new KafkaLagSampler({
          brokers: kafkaBrokers(config),
          clientId: `${CONSUMER_GROUP_ID}-lag`,
          groupId: CONSUMER_GROUP_ID,
          topics: SEARCH_KAFKA_TOPICS,
          logger: new NestRelayLogger(new Logger('ConsumerLag')),
        }),
      inject: [ConfigService],
    },
    ConsumerRuntime,
    InMemoryEventConsumer,
  ],
  exports: [
    ConsumerMetrics,
    KafkaEventHandler,
    KafkaLagSampler,
    ConsumerRuntime,
    InMemoryEventConsumer,
  ],
})
export class EventsModule {}
