import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KafkaDlqPublisher, KafkaLagSampler } from '@ecom/messaging';
import { KafkaEventHandler } from '@ecom/messaging/nest';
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
import { SearchConsumerController } from './search-consumer.controller.js';
import { SEARCH_KAFKA_TOPICS } from './search-topics.js';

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
