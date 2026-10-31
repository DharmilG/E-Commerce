import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  KafkaDlqPublisher,
  KafkaLagSampler,
  type RelayLogger,
} from '@ecom/messaging';

/**
 * The consumer group, which is exactly the service name.
 *
 * The Nest strategy appends `-server` unless told otherwise, and that would be
 * a second group with its own offsets from the raw kafkajs consumer it
 * replaces — so `postfixId: ""` and this constant have to agree.
 */
export const CONSUMER_GROUP_ID = 'search-svc';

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

/**
 * Owns the two connections that are not the consumer itself: the dead-letter
 * producer and the lag gauge.
 *
 * The gauge is started explicitly, after the consumer is up, rather than from
 * `onModuleInit` — a test that builds this module must not open an admin
 * connection to a broker it never asked for.
 */
@Injectable()
export class ConsumerRuntime implements OnModuleDestroy {
  private readonly logger = new Logger(ConsumerRuntime.name);
  private sampling = false;

  constructor(
    private readonly lag: KafkaLagSampler,
    private readonly dlq: KafkaDlqPublisher,
  ) {}

  startLagSampler(): void {
    if (this.sampling) {
      return;
    }
    this.sampling = true;
    this.lag.start();
    this.logger.log('Consumer lag sampling started (every 15s)');
  }

  async onModuleDestroy(): Promise<void> {
    await this.lag.stop();
    await this.dlq.close();
  }
}
