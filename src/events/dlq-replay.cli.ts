import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { Kafka, logLevel, type Consumer, type Producer } from 'kafkajs';
import { Logger } from '@nestjs/common';
import { dlqTopicNameFor } from '@ecom/messaging';
import {
  emptyReplaySummary,
  mergeReplaySummary,
  replayMessages,
  type ReplaySummary,
} from './dlq-replay.js';
import { SEARCH_KAFKA_TOPICS } from './search-topics.js';

/**
 * One-shot DLQ replay tool for search-svc (`srch-003`).
 *
 * Drains `<topic>.dlq` for one or more source topics and re-publishes every
 * recoverable dead letter back to the topic it came from, so the normal
 * consumer path runs it again under the fixed conditions. The interpretation of
 * a dead letter and the decision of what to send live in `dlq-replay.ts` (pure,
 * unit-tested); this file is only the broker wiring around them.
 *
 * It is a *tool*, not a service: run it, it drains to the end of each dead-letter
 * log and exits. A dedicated short-lived consumer group (`search-svc-dlq-replay-*`
 * per run) with `fromBeginning` reads the whole dead-letter topic without
 * touching the live `search-svc` group's committed offsets.
 *
 * Because the consumer dedupes on `search.processed_events`, replaying a dead
 * letter whose event was in fact applied by a later delivery is a harmless
 * no-op — the replay is safe to re-run.
 *
 * Usage (after `pnpm build`):
 *   node --env-file=.env dist/events/dlq-replay.cli.js                 # every subscribed topic
 *   node --env-file=.env dist/events/dlq-replay.cli.js --topic product.updated
 *   node --env-file=.env dist/events/dlq-replay.cli.js --idle-ms 5000 --max 1000
 *
 * Flags:
 *   --topic <name>   Replay only this source topic (default: all of SEARCH_KAFKA_TOPICS).
 *   --idle-ms <n>    Stop a topic's drain after n ms with no new record (default 3000).
 *   --max <n>        Hard cap on records drained per topic, as a safety stop (default 100000).
 */

interface CliOptions {
  brokers: string[];
  topics: string[];
  idleMs: number;
  max: number;
}

const DEFAULT_IDLE_MS = 3000;
const DEFAULT_MAX = 100_000;

function parseArgs(argv: string[]): CliOptions {
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      flags.set(arg.slice(2), argv[i + 1] ?? '');
      i += 1;
    }
  }

  const topicFlag = flags.get('topic');
  const topics = topicFlag ? [topicFlag] : [...SEARCH_KAFKA_TOPICS];

  return {
    brokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092')
      .split(',')
      .map((broker) => broker.trim())
      .filter(Boolean),
    topics,
    idleMs: positiveInt(flags.get('idle-ms'), DEFAULT_IDLE_MS),
    max: positiveInt(flags.get('max'), DEFAULT_MAX),
  };
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function assertKnownTopic(topic: string): void {
  if (!(SEARCH_KAFKA_TOPICS as readonly string[]).includes(topic)) {
    // Not fatal — an operator may be replaying a topic this service consumed
    // before it was registered — but it is almost always a typo, so say so.
    new Logger('DlqReplay').warn(
      `'${topic}' is not in SEARCH_KAFKA_TOPICS (${SEARCH_KAFKA_TOPICS.join(
        ', ',
      )}); replaying it anyway`,
    );
  }
}

/**
 * Drains one dead-letter topic and replays it. Returns the per-topic tally.
 *
 * The drain ends on whichever comes first: `max` records seen, or no new record
 * for `idleMs`. `fromBeginning` guarantees the whole log is read even though a
 * fresh group would otherwise start at the tail.
 */
async function drainAndReplayTopic(
  kafka: Kafka,
  producer: Producer,
  sourceTopic: string,
  options: Pick<CliOptions, 'idleMs' | 'max'>,
  logger: Logger,
): Promise<ReplaySummary> {
  const dlqTopic = dlqTopicNameFor(sourceTopic);
  const groupId = `search-svc-dlq-replay-${sourceTopic.replace(/\W/g, '-')}-${Date.now()}`;

  const summary = emptyReplaySummary();
  let seen = 0;

  const idle = createIdleTimer(options.idleMs);
  const consumer: Consumer = kafka.consumer({
    groupId,
    sessionTimeout: 30_000,
  });

  // Re-reading the same dead letter twice (a rebalance, a re-run) is fine: a
  // replayed event that already landed is deduped downstream, and one that did
  // not is exactly what the operator wanted re-sent.
  const sendPort = { send: producer.send.bind(producer) };

  await consumer.connect();
  await consumer.subscribe({ topic: dlqTopic, fromBeginning: true });

  logger.log(`Draining '${dlqTopic}' (group ${groupId})`);

  await consumer.run({
    eachMessage: async ({ message }) => {
      seen += 1;
      const batch = await replayMessages([message], sendPort, toReplayLogger(logger));
      mergeReplaySummary(summary, batch);
      idle.poke();

      if (seen >= options.max) {
        logger.warn(`Reached --max ${options.max} on '${dlqTopic}'; stopping drain`);
        idle.finish();
      }
    },
  });

  // Seed the idle clock so an empty topic settles and exits rather than hanging.
  // kafkajs gives no "end of log" signal, so a quiet window is the drain's stop.
  idle.poke();
  await idle.done;

  await consumer.stop();
  await consumer.disconnect();

  logger.log(
    `Replayed ${summary.replayed}, skipped ${summary.skipped} from '${dlqTopic}'`,
  );
  return summary;
}

/** A promise that resolves once the timer has not been poked for `ms`. */
function createIdleTimer(ms: number): {
  poke: () => void;
  finish: () => void;
  done: Promise<void>;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resolveDone: () => void = () => {};
  let finished = false;

  const done = new Promise<void>((resolve) => {
    resolveDone = () => {
      if (!finished) {
        finished = true;
        resolve();
      }
    };
  });

  const clear = (): void => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  return {
    poke: () => {
      clear();
      timer = setTimeout(resolveDone, ms);
    },
    finish: () => {
      clear();
      resolveDone();
    },
    done,
  };
}

function toReplayLogger(logger: Logger) {
  return {
    warn: (message: string): void => logger.warn(message),
    debug: (message: string): void => logger.debug(message),
  };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const logger = new Logger('DlqReplay');

  if (options.brokers.length === 0) {
    throw new Error('KAFKA_BROKERS resolved to an empty broker list');
  }

  logger.log(
    `Replaying DLQ for topics [${options.topics.join(', ')}] on ${options.brokers.join(', ')}`,
  );

  const kafka = new Kafka({
    clientId: 'search-svc-dlq-replay',
    brokers: options.brokers,
    logLevel: logLevel.ERROR,
    connectionTimeout: 5000,
  });

  const producer: Producer = kafka.producer();
  await producer.connect();

  const total = emptyReplaySummary();
  const perTopic: Record<string, ReplaySummary> = {};

  try {
    for (const topic of options.topics) {
      assertKnownTopic(topic);
      const summary = await drainAndReplayTopic(kafka, producer, topic, options, logger);
      perTopic[topic] = summary;
      mergeReplaySummary(total, summary);
    }
  } finally {
    await producer.disconnect();
  }

  logger.log(
    `Replay complete — replayed ${total.replayed}, skipped ${total.skipped} ` +
      `(unparsable ${total.skipReasons.unparsable}, no-source-topic ${total.skipReasons['no-source-topic']}, ` +
      `no-payload ${total.skipReasons['no-payload']})`,
  );
  // Machine-readable tail so a wrapper or CI step can parse the outcome.
  process.stdout.write(`${JSON.stringify({ perTopic, total })}\n`);
}

// Guard so importing this module (e.g. from a type check) never opens a socket:
// only run when Node executes this file as the entry point.
const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    new Logger('DlqReplay').error(
      error instanceof Error ? error.stack ?? error.message : String(error),
    );
    process.exitCode = 1;
  });
}

export { main, parseArgs };
