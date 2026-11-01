import {
  Injectable,
  Logger,
  type INestApplication,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createKafkaConsumerStrategy } from '@ecom/messaging/nest';
import { KafkaDlqPublisher, type RelayLogger } from '@ecom/messaging';

/**
 * The consumer group, which is exactly the service name.
 *
 * The Nest strategy appends `-server` unless told otherwise, and that would be
 * a second group with its own offsets — so `postfixId: ""` and this constant
 * have to agree.
 */
export const CONSUMER_GROUP_ID = 'cart-svc';

/** `KAFKA_BROKERS`, split the way every other consumer in the platform does. */
export function kafkaBrokers(config: ConfigService): string[] {
  return config
    .get<string>('KAFKA_BROKERS', 'localhost:9092')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
}

/**
 * Adapts the shared protocol's three-method logger onto Nest's, so consumer
 * warnings land in the same stream as the rest of the service's logs.
 */
export class NestRelayLogger implements RelayLogger {
  constructor(private readonly logger: Logger) {}

  debug(message: string): void {
    this.logger.debug(message);
  }

  warn(message: string): void {
    this.logger.warn(message);
  }

  error(message: string, error?: unknown): void {
    this.logger.error(message, formatError(error));
  }
}

/** Flattens a thrown value into something Nest prints readably. */
function formatError(error: unknown): string | undefined {
  if (error instanceof Error) {
    return error.stack ?? error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (
    typeof error === 'number' ||
    typeof error === 'boolean' ||
    typeof error === 'bigint'
  ) {
    return `${error}`;
  }
  if (error === undefined || error === null) {
    return undefined;
  }

  return JSON.stringify(error);
}

const consumerLogger = new Logger('EventConsumer');

/** How long to wait before re-attempting a consumer start. */
const RECONNECT_DELAY_MS = 5000;

/**
 * Starts the `order.created` consumer on the Nest Kafka transport.
 *
 * Deliberately separate from the HTTP bootstrap: an e2e suite must never join a
 * consumer group, so the suites set `KAFKA_CONSUMER_ENABLED=false` and the
 * switch is checked here rather than by whether the module happens to exist.
 *
 * `connectMicroservice` registers the strategy and `startAllMicroservices` is
 * what subscribes and starts the run loop — `app.listen()` does neither in this
 * Nest version.
 *
 * A broker that is down does **not** stop the service: cart reads and writes
 * from PostgreSQL, and refusing to serve a shopping cart because Kafka is
 * restarting is a worse outcome than a cart that converts seconds later. So a
 * failed start is retried every five seconds, and `main.ts` does not await it.
 */
export async function startEventConsumer(
  app: INestApplication,
  config: ConfigService,
): Promise<boolean> {
  const enabled = config.get<string | boolean>('KAFKA_CONSUMER_ENABLED', true);

  if (enabled === false || enabled === 'false') {
    consumerLogger.warn(
      'KAFKA_CONSUMER_ENABLED=false; the order.created consumer is not started and carts will not convert on checkout',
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

  for (let attempt = 1; ; attempt += 1) {
    try {
      await app.startAllMicroservices();
      consumerLogger.log(
        `Order consumer started: group ${CONSUMER_GROUP_ID} on the Nest Kafka transport`,
      );
      return true;
    } catch (error) {
      consumerLogger.error(
        `Order consumer failed to start (attempt ${attempt}): ${describe(error)}. Retrying in ${RECONNECT_DELAY_MS / 1000}s`,
      );
      await pause(RECONNECT_DELAY_MS);
    }
  }
}

/**
 * Closes the dead-letter producer on shutdown.
 *
 * The consumer itself is stopped by Nest; the DLQ publisher owns a separate
 * kafkajs producer that would otherwise keep the process alive.
 */
@Injectable()
export class ConsumerRuntime implements OnModuleDestroy {
  constructor(private readonly dlq: KafkaDlqPublisher) {}

  async onModuleDestroy(): Promise<void> {
    await this.dlq.close();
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
