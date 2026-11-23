import { Logger, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { createKafkaConsumerStrategy } from '@ecom/messaging/nest/consumer';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { CacheControlInterceptor } from './common/interceptors/cache-control.interceptor.js';
import { requestIdMiddleware } from './common/http/request-id.js';
import {
  CONSUMER_GROUP_ID,
  ConsumerRuntime,
  kafkaBrokers,
} from './events/consumer-runtime.js';

/**
 * Shared HTTP setup used by both the production bootstrap and e2e tests so
 * global behavior cannot drift between the two.
 */
export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('/api/v1', {
    exclude: ['health', 'health/ready'],
  });

  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '1mb' });

  app.use(requestIdMiddleware);
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new CacheControlInterceptor());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.getHttpAdapter().getInstance().disable('x-powered-by');
}

const consumerLogger = new Logger('EventConsumer');

/**
 * How long to wait before re-attempting a consumer start. The same five seconds
 * the hand-written consumer used, because nothing about the broker's startup
 * order changed.
 */
const RECONNECT_DELAY_MS = 5000;

// ADR-testing: consumer separate from configureApp (see Documentation/ARCHITECTURE_DECISIONS.md)
export async function configureEventConsumer(
  app: INestApplication,
  config: ConfigService,
): Promise<boolean> {
  const enabled = config.get<string | boolean>('KAFKA_CONSUMER_ENABLED', true);

  if (enabled === false || enabled === 'false') {
    consumerLogger.warn(
      'KAFKA_CONSUMER_ENABLED=false; the event consumer is not started and the index will not follow the catalog',
    );
    return false;
  }

  app.connectMicroservice({
    strategy: createKafkaConsumerStrategy({
      brokers: kafkaBrokers(config),
      clientId: CONSUMER_GROUP_ID,
      groupId: CONSUMER_GROUP_ID,
    }),
  });

  const started = await startEventsWithRetry(app);

  if (started) {
    // Sampled only once there is a consumer: a gauge over a group that has not
    // joined would report the whole topic as lag.
    app.get(ConsumerRuntime).startLagSampler();
    consumerLogger.log(
      `Event consumer started: group ${CONSUMER_GROUP_ID} on the Nest Kafka transport`,
    );
  }

  return started;
}

/**
 * Retries until the consumer is up.
 *
 * The wait is unref'd, so a process whose consumer never connects can still
 * exit on its own; and the loop itself is `await`ed by whoever wants to know
 * when the consumer is live.
 */
async function startEventsWithRetry(app: INestApplication): Promise<boolean> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await app.startAllMicroservices();
      return true;
    } catch (error) {
      consumerLogger.error(
        `Event consumer failed to start (attempt ${attempt}): ${describe(error)}. Retrying in ${RECONNECT_DELAY_MS / 1000}s`,
      );
      await pause(RECONNECT_DELAY_MS);
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });
}
