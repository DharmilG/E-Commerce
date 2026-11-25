import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  sendEmailJobSchema,
  TASK_QUEUES,
  type SendEmailJob,
} from '@ecom/contracts';
import { ConsumerMetrics, KafkaDlqPublisher } from '@ecom/messaging';
import {
  KafkaEventHandler,
  type KafkaEventHandlerOptions,
} from '@ecom/messaging/nest/consumer';
import { createSqsTaskModule } from '@ecom/messaging/nest/tasks';
import {
  CONSUMER_GROUP_ID,
  ConsumerRuntime,
  NestRelayLogger,
  kafkaBrokers,
} from './consumer-runtime.js';
import { NotifyConsumerController } from './notify-consumer.controller.js';
import { NotifyEventHandler } from './handlers.js';
import { NotifyTaskPublisher } from './task-publisher.js';
import {
  NOTIFY_SEND_EMAIL_HANDLER,
  NotifyWorkerModule,
} from '../tasks/notify-worker.module.js';

export const RETRY_BUDGET_MS = 20_000;

/** Shared by the Nest provider and the ladder regression test. */
export function createNotifyEventHandler(
  dlq: KafkaDlqPublisher,
  metrics: ConsumerMetrics,
  overrides: Partial<KafkaEventHandlerOptions> = {},
): KafkaEventHandler {
  return new KafkaEventHandler({
    dlq,
    metrics,
    logger: new NestRelayLogger(new Logger('KafkaConsumer')),
    retryBudgetMs: RETRY_BUDGET_MS,
    ...overrides,
  });
}

/**
 * Four events in, one task queue out. The poller is off by default so a local
 * run without LocalStack stays quiet; the producer is always available.
 * SQS_TASKS_ENABLED=true opts into the worker explicitly.
 */
@Module({
  imports: [
    createSqsTaskModule<SendEmailJob>({
      queue: TASK_QUEUES.notifySendEmail,
      payloadSchema: sendEmailJobSchema,
      handlerToken: NOTIFY_SEND_EMAIL_HANDLER,
      imports: [NotifyWorkerModule],
      enabled: () => process.env.SQS_TASKS_ENABLED === 'true',
    }),
  ],
  controllers: [NotifyConsumerController],
  providers: [
    NotifyEventHandler,
    NotifyTaskPublisher,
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
        createNotifyEventHandler(dlq, metrics),
      inject: [KafkaDlqPublisher, ConsumerMetrics],
    },
    ConsumerRuntime,
  ],
  exports: [KafkaEventHandler, NotifyEventHandler, NotifyTaskPublisher],
})
export class EventsModule {}
