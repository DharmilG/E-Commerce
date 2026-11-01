import { describe, expect, it, vi } from 'vitest';
import {
  emptyReplaySummary,
  mergeReplaySummary,
  planReplay,
  replayMessages,
  type DlqMessageLike,
  type ReplayProducerPort,
} from '../src/events/dlq-replay.js';

/**
 * Unit coverage for the pure half of `srch-003`: the interpretation of a
 * dead-letter record and the decision of what a replay pass would send. No
 * broker, no database — the CLI in `dlq-replay.cli.ts` is only the wiring around
 * these two functions.
 */

/** Builds a `<topic>.dlq` message value in the exact shape `KafkaDlqPublisher` writes. */
function dlqValue(fields: Record<string, unknown>): string {
  return JSON.stringify({
    source: { topic: 'product.updated', partition: 0, offset: '42' },
    failedAt: '2026-10-31T10:00:00.000Z',
    reason: 'invalid-payload',
    error: 'payload failed schema',
    ...fields,
  });
}

function message(
  value: unknown,
  key: Buffer | string | null = 'product-1',
): DlqMessageLike {
  return { key, value: value as DlqMessageLike['value'] };
}

describe('planReplay', () => {
  it('recovers the parsed envelope from originalPayload', () => {
    const envelope = {
      id: 'evt-1',
      type: 'product.updated',
      producer: 'catalog-svc',
      timestamp: '2026-10-31T10:00:00.000Z',
      payload: { productId: 'p-1', name: 'Fixed', slug: 'fixed' },
    };

    const plan = planReplay(message(dlqValue({ originalPayload: envelope })));

    expect(plan).toEqual({
      kind: 'replay',
      topic: 'product.updated',
      key: 'product-1',
      value: JSON.stringify(envelope),
      eventId: 'evt-1',
      deadLetterReason: 'invalid-payload',
    });
  });

  it('falls back to rawValue when nothing parsed (invalid-json)', () => {
    const raw = '{"id":"evt-2" not json';
    const plan = planReplay(
      message(dlqValue({ rawValue: raw, reason: 'invalid-json' })),
    );

    expect(plan.kind).toBe('replay');
    if (plan.kind === 'replay') {
      expect(plan.value).toBe(raw);
      expect(plan.eventId).toBeUndefined();
      expect(plan.deadLetterReason).toBe('invalid-json');
    }
  });

  it('prefers originalPayload over rawValue when both are present', () => {
    const plan = planReplay(
      message(dlqValue({ originalPayload: { id: 'evt-3' }, rawValue: 'garbage' })),
    );

    expect(plan.kind).toBe('replay');
    if (plan.kind === 'replay') {
      expect(JSON.parse(plan.value)).toEqual({ id: 'evt-3' });
    }
  });

  it('decodes Buffer key and value the way kafkajs delivers them', () => {
    const envelope = { id: 'evt-4', type: 'product.updated' };
    const plan = planReplay({
      key: Buffer.from('product-4', 'utf8'),
      value: Buffer.from(dlqValue({ originalPayload: envelope }), 'utf8'),
    });

    expect(plan.kind).toBe('replay');
    if (plan.kind === 'replay') {
      expect(plan.key).toBe('product-4');
      expect(JSON.parse(plan.value)).toEqual(envelope);
    }
  });

  it('sends with a null key when the dead letter carried none', () => {
    const plan = planReplay(
      message(dlqValue({ originalPayload: { id: 'evt-5' } }), null),
    );

    expect(plan.kind).toBe('replay');
    if (plan.kind === 'replay') {
      expect(plan.key).toBeNull();
    }
  });

  it('skips a message with no value', () => {
    expect(planReplay({ value: null })).toEqual({
      kind: 'skip',
      reason: 'unparsable',
      detail: 'dead-letter message had no value',
    });
  });

  it('skips a value that is not JSON', () => {
    const plan = planReplay(message('not json at all'));

    expect(plan.kind).toBe('skip');
    if (plan.kind === 'skip') {
      expect(plan.reason).toBe('unparsable');
      expect(plan.detail).toContain('not JSON');
    }
  });

  it('skips a JSON scalar that is not an object', () => {
    expect(planReplay(message('"just a string"')).kind).toBe('skip');
    expect(planReplay(message('42'))).toMatchObject({
      kind: 'skip',
      reason: 'unparsable',
    });
  });

  it('skips a record with no source topic', () => {
    const plan = planReplay(
      message(JSON.stringify({ reason: 'x', originalPayload: { id: 'evt-6' } })),
    );

    expect(plan).toMatchObject({ kind: 'skip', reason: 'no-source-topic' });
  });

  it('refuses to replay a record whose source topic is itself a dead letter', () => {
    const plan = planReplay(
      message(
        JSON.stringify({
          source: { topic: 'product.updated.dlq' },
          originalPayload: { id: 'evt-7' },
        }),
      ),
    );

    expect(plan.kind).toBe('skip');
    if (plan.kind === 'skip') {
      expect(plan.reason).toBe('no-source-topic');
      expect(plan.detail).toContain('dead-letter topic');
    }
  });

  it('skips a record carrying neither originalPayload nor rawValue', () => {
    const plan = planReplay(message(dlqValue({})));

    expect(plan).toMatchObject({ kind: 'skip', reason: 'no-payload' });
  });
});

describe('replayMessages', () => {
  /** A producer port that records every send instead of talking to a broker. */
  function recordingProducer(): ReplayProducerPort & {
    sent: { topic: string; key: string | null; value: string }[];
  } {
    const sent: { topic: string; key: string | null; value: string }[] = [];
    return {
      sent,
      async send(record) {
        for (const m of record.messages) {
          sent.push({ topic: record.topic, key: m.key ?? null, value: m.value });
        }
      },
    };
  }

  it('sends each recoverable record to its source topic and tallies the rest', async () => {
    const producer = recordingProducer();
    const messages: DlqMessageLike[] = [
      message(dlqValue({ originalPayload: { id: 'evt-a' } }), 'k-a'),
      message(dlqValue({}), null), // no-payload → skipped
      message('broken json', 'k-c'), // unparsable → skipped
      message(dlqValue({ rawValue: '{"id":"evt-d"}', reason: 'invalid-json' }), 'k-d'),
    ];

    const summary = await replayMessages(messages, producer);

    expect(summary.replayed).toBe(2);
    expect(summary.skipped).toBe(2);
    expect(summary.skipReasons['no-payload']).toBe(1);
    expect(summary.skipReasons.unparsable).toBe(1);
    expect(summary.skipReasons['no-source-topic']).toBe(0);

    // Only the replayable records were sent, in order, to the source topic.
    expect(producer.sent).toEqual([
      { topic: 'product.updated', key: 'k-a', value: JSON.stringify({ id: 'evt-a' }) },
      { topic: 'product.updated', key: 'k-d', value: '{"id":"evt-d"}' },
    ]);
  });

  it('does not send anything for a batch of only-skips', async () => {
    const producer = recordingProducer();
    const summary = await replayMessages([message(dlqValue({}))], producer);

    expect(summary.replayed).toBe(0);
    expect(summary.skipped).toBe(1);
    expect(producer.sent).toHaveLength(0);
  });

  it('propagates a producer rejection rather than swallowing it', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('broker unreachable'));
    const producer: ReplayProducerPort = { send };

    await expect(
      replayMessages([message(dlqValue({ originalPayload: { id: 'evt-x' } }))], producer),
    ).rejects.toThrow('broker unreachable');
  });

  it('logs a warning per skipped record and nothing per replayed one', async () => {
    const warn = vi.fn();
    const debug = vi.fn();
    await replayMessages(
      [message(dlqValue({})), message(dlqValue({ originalPayload: { id: 'e' } }))],
      recordingProducer(),
      { warn, debug },
    );

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('no-payload');
    expect(debug).toHaveBeenCalledTimes(1);
  });
});

describe('summary helpers', () => {
  it('merges two tallies reason by reason', () => {
    const left = emptyReplaySummary();
    left.replayed = 1;
    left.skipReasons.unparsable = 2;

    const right = emptyReplaySummary();
    right.replayed = 3;
    right.skipped = 4;
    right.skipReasons.unparsable = 1;
    right.skipReasons['no-payload'] = 3;

    const merged = mergeReplaySummary(left, right);

    expect(merged).toBe(left);
    expect(merged.replayed).toBe(4);
    expect(merged.skipped).toBe(4);
    expect(merged.skipReasons.unparsable).toBe(3);
    expect(merged.skipReasons['no-payload']).toBe(3);
    expect(merged.skipReasons['no-source-topic']).toBe(0);
  });
});
