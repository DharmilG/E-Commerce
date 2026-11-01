/**
 * DLQ replay for the search index (`srch-003`).
 *
 * A dead letter parked in `<topic>.dlq` is the JSON record written by the shared
 * `KafkaDlqPublisher`, whose shape this file is the only place that re-states:
 *
 * ```jsonc
 * {
 *   "source": { "topic": "product.updated", "partition": 0, "offset": "42" },
 *   "failedAt": "2026-10-31T10:00:00.000Z",
 *   "reason": "invalid-payload",         // or invalid-json / invalid-envelope / transient-exhausted
 *   "error": "…",
 *   "originalPayload": { … },            // present when the body parsed but was rejected
 *   "rawValue": "…"                       // present for invalid-json, where nothing parsed
 * }
 * ```
 *
 * Replaying means sending the ORIGINAL event back to its source topic so the
 * normal consumer path runs it again. Whatever had to be fixed — a contract that
 * has since been corrected, a broker that came back, a poison record the
 * operator chose to retry — happens between the dead letter and the replay; this
 * module only decides, from one record, whether there is anything recoverable to
 * move back and, if so, where it goes and under which partition key.
 *
 * The plan step is pure and dependency-free (no broker, no database) so the
 * exact interpretation of a dead-letter record is unit-testable. The
 * orchestrator takes a structural producer port, so a test can assert on what a
 * whole replay pass would send without standing up Kafka.
 */

/**
 * The suffix `@ecom/messaging` appends to name a dead-letter topic. Inlined so
 * this module stays free of a broker-side import: the guard in `planReplay` only
 * needs to recognize a `.dlq` name, not resolve one.
 */
const DLQ_SUFFIX = '.dlq';

/**
 * The slice of a consumed message the replay reads. `key` and `value` are what
 * kafkajs hands over (`Buffer`), but a test can pass plain strings — the shape
 * is deliberately wider than kafkajs' `Message` so neither side is forced to
 * reproduce the other's full type.
 */
export interface DlqMessageLike {
  key?: Buffer | string | null;
  value?: Buffer | string | null;
}

/** The reason a dead letter was not replayable, as reported to the operator. */
export type ReplaySkipReason = 'unparsable' | 'no-source-topic' | 'no-payload';

/**
 * What one dead-letter record boils down to: either a record to re-publish to
 * its source topic, or a reason this record is left where it is.
 */
export type ReplayPlan =
  | {
      kind: 'replay';
      /** The original event topic `record.source.topic` pointed at. */
      topic: string;
      /** The dead letter's partition key, carried through so ordering holds. */
      key: string | null;
      /** The bytes to re-publish: the recovered original envelope. */
      value: string;
      /** `originalPayload.id` when present — logging only, never a decision. */
      eventId?: string;
      /** The reason the record was dead-lettered — logging only. */
      deadLetterReason?: string;
    }
  | { kind: 'skip'; reason: ReplaySkipReason; detail: string };

/**
 * The slice of a kafkajs producer the replay needs. `KafkaProducerLike` in
 * `@ecom/messaging` is the same shape on the write side; keeping it structural
 * here means a test can record sends without a broker.
 */
export interface ReplayProducerPort {
  send(record: {
    topic: string;
    messages: { key: string | null; value: string }[];
  }): Promise<unknown>;
}

/** Minimal logging seam so the orchestrator stays usable from a CLI and a test. */
export interface ReplayLogger {
  warn(message: string): void;
  debug(message: string): void;
}

const NOOP_LOGGER: ReplayLogger = { warn: () => {}, debug: () => {} };

/** Tally of one replay pass, for the operator's summary line. */
export interface ReplaySummary {
  replayed: number;
  skipped: number;
  skipReasons: Record<ReplaySkipReason, number>;
}

/** A zeroed tally; handy for callers that fold several topics into one report. */
export function emptyReplaySummary(): ReplaySummary {
  return {
    replayed: 0,
    skipped: 0,
    skipReasons: { 'unparsable': 0, 'no-source-topic': 0, 'no-payload': 0 },
  };
}

/** Adds `right` into `left` and returns `left`, so passes can be accumulated. */
export function mergeReplaySummary(
  left: ReplaySummary,
  right: ReplaySummary,
): ReplaySummary {
  left.replayed += right.replayed;
  left.skipped += right.skipped;
  for (const reason of Object.keys(right.skipReasons) as ReplaySkipReason[]) {
    left.skipReasons[reason] += right.skipReasons[reason];
  }
  return left;
}

/**
 * Classifies one dead-letter record into a replay plan.
 *
 * Three cases are recovered, in priority order:
 *  1. `originalPayload` — the body parsed but was rejected or failed downstream,
 *     so the parsed envelope is re-published verbatim.
 *  2. `rawValue` — nothing parsed (invalid-json); the original bytes are
 *     re-published unchanged, and the consumer decides again whether they are
 *     still poison.
 *
 * Everything else is skipped rather than guessed at: a record with no source
 * topic, a source topic that *is* a dead letter (which would replay into the
 * DLQ and loop), or a record carrying neither recoverable field.
 */
export function planReplay(message: DlqMessageLike): ReplayPlan {
  const raw = decodeField(message.value);
  if (raw === null) {
    return {
      kind: 'skip',
      reason: 'unparsable',
      detail: 'dead-letter message had no value',
    };
  }

  let record: unknown;
  try {
    record = JSON.parse(raw);
  } catch (error) {
    return {
      kind: 'skip',
      reason: 'unparsable',
      detail: `dead-letter value was not JSON: ${describeError(error)}`,
    };
  }

  const parsed = asRecord(record);
  if (!parsed) {
    return { kind: 'skip', reason: 'unparsable', detail: 'dead-letter record was not an object' };
  }

  const source = asRecord(parsed['source']);
  const sourceTopic = source ? readNonEmptyString(source['topic']) : null;
  if (!sourceTopic) {
    return {
      kind: 'skip',
      reason: 'no-source-topic',
      detail: 'record.source.topic was missing or empty',
    };
  }

  if (sourceTopic.endsWith(DLQ_SUFFIX)) {
    // The source of a dead letter is never itself a dead letter; a record that
    // claims so would replay back into a `.dlq` and loop. Leave it parked.
    return {
      kind: 'skip',
      reason: 'no-source-topic',
      detail: `refusing to replay into dead-letter topic '${sourceTopic}'`,
    };
  }

  const originalPayload = parsed['originalPayload'];
  const rawValue = parsed['rawValue'];

  if (originalPayload !== undefined && originalPayload !== null) {
    const payload = asRecord(originalPayload);
    return {
      kind: 'replay',
      topic: sourceTopic,
      key: decodeField(message.key),
      value: JSON.stringify(originalPayload),
      eventId: payload ? readNonEmptyString(payload['id']) ?? undefined : undefined,
      deadLetterReason: readNonEmptyString(parsed['reason']) ?? undefined,
    };
  }

  if (typeof rawValue === 'string') {
    return {
      kind: 'replay',
      topic: sourceTopic,
      key: decodeField(message.key),
      value: rawValue,
      deadLetterReason: readNonEmptyString(parsed['reason']) ?? undefined,
    };
  }

  return {
    kind: 'skip',
    reason: 'no-payload',
    detail: 'record carried neither originalPayload nor rawValue',
  };
}

/**
 * Runs a replay pass over a batch of dead-letter records: plans each, sends the
 * recoverable ones back to their source topics, and tallies the rest.
 *
 * A producer rejection is deliberately *not* swallowed — the caller (the CLI)
 * decides whether to abort, because a half-sent pass is safer re-run than a
 * silently-short one, and the consumer's `processed_events` dedupe makes a
 * re-replay of an already-applied event a no-op.
 */
export async function replayMessages(
  messages: readonly DlqMessageLike[],
  producer: ReplayProducerPort,
  logger: ReplayLogger = NOOP_LOGGER,
): Promise<ReplaySummary> {
  const summary = emptyReplaySummary();

  for (const message of messages) {
    const plan = planReplay(message);

    if (plan.kind === 'skip') {
      summary.skipped += 1;
      summary.skipReasons[plan.reason] += 1;
      logger.warn(`DLQ record skipped (${plan.reason}): ${plan.detail}`);
      continue;
    }

    await producer.send({
      topic: plan.topic,
      messages: [{ key: plan.key, value: plan.value }],
    });
    summary.replayed += 1;
    logger.debug(
      `Replayed event ${plan.eventId ?? '<unknown>'} back to '${plan.topic}' ` +
        `(dead-lettered as ${plan.deadLetterReason ?? 'unknown'})`,
    );
  }

  return summary;
}

function decodeField(value: Buffer | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    return value;
  }
  if (Buffer.isBuffer(value)) {
    return value.toString('utf8');
  }
  return String(value);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
