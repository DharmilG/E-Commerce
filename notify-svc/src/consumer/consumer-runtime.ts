import {
  Injectable,
  Logger,
  type INestApplication,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KafkaDlqPublisher, type RelayLogger } from '@ecom/messaging';
import { createKafkaConsumerStrategy } from '@ecom/messaging/nest/consumer';

/** One group, named exactly the service: Nest's `-server` suffix would split offsets. */
export const CONSUMER_GROUP_ID = 'notify-svc';

export function kafkaBrokers(config: ConfigService): string[] {
  return config
    .get<string>('KAFKA_BROKERS', 'localhost:9092')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
}

export class NestRelayLogger implements RelayLogger {
  constructor(private readonly logger: Logger) {}
  debug(message: string): void {
    this.logger.debug(message);
  }
  warn(message: string): void {
    this.logger.warn(message);
  }
  error(message: string, error?: unknown): void {
    this.logger.error(message, error instanceof Error ? error.stack : String(error));
  }
}

const consumerLogger = new Logger('EventConsumer');
const RECONNECT_DELAY_MS = 5000;

/**
 * The consumer starts separately from HTTP so e2e suites can park it with
 * KAFKA_CONSUMER_ENABLED=false. A broker that is down does not stop the API;
 * the start is retried every five seconds and never rejects.
 */
export async function startEventConsumer(
  app: INestApplication,
  config: ConfigService,
): Promise<boolean> {
  const enabled = config.get<string | boolean>('KAFKA_CONSUMER_ENABLED', true);
  if (enabled === false || enabled === 'false') {
    consumerLogger.warn('KAFKA_CONSUMER_ENABLED=false; notify events are not consumed');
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
      consumerLogger.log(`Notify consumer started: group ${CONSUMER_GROUP_ID}`);
      return true;
    } catch (error) {
      consumerLogger.error(
        `Notify consumer failed to start (attempt ${attempt}): ${describe(error)}. Retrying in ${RECONNECT_DELAY_MS / 1000}s`,
      );
      await pause(RECONNECT_DELAY_MS);
    }
  }
}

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
