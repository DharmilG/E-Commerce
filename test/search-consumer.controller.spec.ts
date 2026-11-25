import { describe, expect, it, vi } from 'vitest';
import type { KafkaContext } from '@nestjs/microservices';
import {
  KafkaDlqPublisher,
  RecordingLogger,
  type KafkaProducerLike,
} from '@ecom/messaging';
import {
  KafkaConsumerStalledError,
  KafkaEventHandler,
  type KafkaEventHandlerOptions,
} from '@ecom/messaging/nest/consumer';
import { ConsumerMetrics } from '../src/events/consumer-metrics.js';
import { INDEX_CONSTRAINT_VIOLATION, translateIndexError } from '../src/events/index-errors.js';
import { SearchConsumerController } from '../src/events/search-consumer.controller.js';
import type {
  HandleEventOutcome,
  IndexerService,
} from '../src/indexer/indexer.service.js';

// A test helper may vary any knob except the DLQ publisher, which the suite
// owns so its mock producer is the one every send assertion inspects.
type HandlerOverrides = Partial<Omit<KafkaEventHandlerOptions, 'dlq'>>;

const EVENT_ID = '0190a8b0-0000-7000-8000-00000000e201';

const INDEXED: HandleEventOutcome = {
  kind: 'indexed',
  status: 'accepted',
  eventId: EVENT_ID,
};

const envelope = (type = 'product.updated') => ({
  id: EVENT_ID,
  type,
  version: 1,
  idempotencyKey: EVENT_ID,
  producer: 'catalog-svc',
  timestamp: '2026-10-30T10:00:00.000Z',
  payload: { productId: '0190a8b0-0000-7000-8000-000000000001' },
});

/**
 * These cases are the ten the hand-written `KafkaEventConsumer` spec covered,
 * re-pointed at the controller. The protocol itself is tested in
 * `@ecom/messaging`; what is asserted here is that search-svc is wired to it
 * correctly — the right topic per route, the right indexer call, and no
 * behaviour loss against the consumer this replaces.
 */
describe('SearchConsumerController', () => {
  const order: string[] = [];
  let indexer: { handleEvent: ReturnType<typeof vi.fn> };
  let metrics: ConsumerMetrics;
  let producer: {
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    send: ReturnType<typeof vi.fn>;
  };
  let commitOffsets: ReturnType<typeof vi.fn>;
  let controller: SearchConsumerController;

  const context = (
    offset: string,
    partition = 0,
    key: string | null = 'key-123',
  ) =>
    ({
      getMessage: () => ({ offset, key }),
      getPartition: () => partition,
      getConsumer: () => ({ commitOffsets }),
    }) as unknown as KafkaContext;

  const sentRecord = (): Record<string, unknown> => {
    const [request] = producer.send.mock.calls[0] as [
      { topic: string; messages: { value: string }[] },
    ];
    return JSON.parse(request.messages[0]!.value) as Record<string, unknown>;
  };

  const sentTopic = (): string => {
    const [request] = producer.send.mock.calls[0] as [{ topic: string }];
    return request.topic;
  };

  /**
   * Built per case rather than in `beforeEach` because one case has to pass
   * `translateError`: the terminal mapping belongs to search-svc, and proving the
   * consumer is wired to it is the point of that case.
   */
  const buildHandler = (overrides: HandlerOverrides = {}) => {
    const dlq = new KafkaDlqPublisher({
      brokers: ['localhost:9092'],
      clientId: 'search-svc-test',
      producer: producer as KafkaProducerLike,
      clock: () => new Date('2026-10-31T12:00:00.000Z'),
    });

    return new KafkaEventHandler({
      ...overrides,
      dlq,
      metrics,
      logger: new RecordingLogger(),
      maxRetries: 2,
      retryDelaysMs: [1, 2],
      sleep: async () => {
        order.push('sleep');
      },
    });
  };

  const buildController = (overrides: HandlerOverrides = {}) =>
    new SearchConsumerController(
      buildHandler(overrides),
      indexer as unknown as IndexerService,
    );

  beforeEach(() => {
    order.length = 0;
    indexer = { handleEvent: vi.fn() };
    metrics = new ConsumerMetrics();

    commitOffsets = vi.fn().mockImplementation(() => {
      order.push('commit');
      return Promise.resolve();
    });
    producer = {
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn().mockResolvedValue(undefined),
      send: vi.fn().mockImplementation(() => {
        order.push('dlq');
        return Promise.resolve({});
      }),
    };

    controller = buildController();
  });

  it('indexes a valid message, commits the next offset, and counts it', async () => {
    indexer.handleEvent.mockResolvedValue(INDEXED);
    const value = envelope();

    await controller.onProductUpdated(JSON.stringify(value), context('42'));

    expect(indexer.handleEvent).toHaveBeenCalledWith(value);
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'product.updated', partition: 0, offset: '43' },
    ]);
    expect(producer.send).not.toHaveBeenCalled();
    expect(metrics.snapshot()).toMatchObject({ accepted: 1, dlq: 0 });
  });

  it('routes malformed JSON to the topic DLQ and commits the offset', async () => {
    await controller.onProductUpdated('not-valid-json{[[[', context('10', 0, null));

    expect(indexer.handleEvent).not.toHaveBeenCalled();
    expect(sentTopic()).toBe('product.updated.dlq');

    const record = sentRecord();
    expect(record.reason).toBe('invalid-json');
    expect(record.rawValue).toBe('not-valid-json{[[[');
    expect(record.source).toEqual({
      topic: 'product.updated',
      partition: 0,
      offset: '10',
    });

    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'product.updated', partition: 0, offset: '11' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ invalid: 1, dlq: 1 });
  });

  it('routes an invalid payload to the DLQ without retrying', async () => {
    indexer.handleEvent.mockResolvedValue({
      kind: 'invalid',
      stage: 'payload',
      topic: 'product.updated',
      error: 'price: required',
    } satisfies HandleEventOutcome);

    await controller.onProductUpdated(
      JSON.stringify(envelope()),
      context('70', 2),
    );

    // A malformed payload can never succeed, so it must not enter the ladder.
    expect(indexer.handleEvent).toHaveBeenCalledTimes(1);
    expect(producer.send).toHaveBeenCalledTimes(1);
    expect(sentRecord().reason).toBe('invalid-payload');
    expect(sentRecord().error).toBe('price: required');
    expect(sentRecord().originalPayload).toMatchObject({
      type: 'product.updated',
    });
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'product.updated', partition: 2, offset: '71' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ invalid: 1, dlq: 1 });
  });

  it('labels an envelope-stage rejection as invalid-envelope', async () => {
    indexer.handleEvent.mockResolvedValue({
      kind: 'invalid',
      stage: 'envelope',
      error: 'producer: Required',
    } satisfies HandleEventOutcome);

    await controller.onCategoryUpdated(
      JSON.stringify({ id: 'x', payload: {} }),
      context('5'),
    );

    expect(producer.send).toHaveBeenCalledTimes(1);
    expect(sentTopic()).toBe('category.updated.dlq');
    expect(sentRecord().reason).toBe('invalid-envelope');
  });

  it('commits an ignored event with a counter and no DLQ write', async () => {
    indexer.handleEvent.mockResolvedValue({
      kind: 'ignored',
      reason: 'not-subscribed',
      type: 'cms.updated',
    } satisfies HandleEventOutcome);

    await controller.onBlogUpdated(
      JSON.stringify(envelope('cms.updated')),
      context('31', 1),
    );

    expect(producer.send).not.toHaveBeenCalled();
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'blog.updated', partition: 1, offset: '32' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ ignored: 1, dlq: 0 });
  });

  it('commits a duplicate without writing to the index again', async () => {
    indexer.handleEvent.mockResolvedValue({
      kind: 'duplicate',
      eventId: EVENT_ID,
    } satisfies HandleEventOutcome);

    await controller.onProductUpdated(
      JSON.stringify(envelope()),
      context('80'),
    );

    expect(producer.send).not.toHaveBeenCalled();
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'product.updated', partition: 0, offset: '81' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ duplicate: 1, accepted: 0 });
  });

  it('retries on failure and succeeds on a subsequent attempt', async () => {
    indexer.handleEvent
      .mockRejectedValueOnce(new Error('transient error'))
      .mockResolvedValueOnce({
        kind: 'indexed',
        status: 'skipped',
        eventId: 'e',
      } satisfies HandleEventOutcome);

    await controller.onCategoryUpdated(
      JSON.stringify(envelope('category.updated')),
      context('99'),
    );

    expect(indexer.handleEvent).toHaveBeenCalledTimes(2);
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'category.updated', partition: 0, offset: '100' },
    ]);
    expect(producer.send).not.toHaveBeenCalled();
    expect(metrics.snapshot()).toMatchObject({ skipped: 1 });
  });

  it('exhausts retries, dead-letters, and only then commits', async () => {
    indexer.handleEvent.mockRejectedValue(new Error('permanent error'));

    await controller.onBlogUpdated(
      JSON.stringify(envelope('blog.updated')),
      context('200', 1, 'b-1'),
    );

    expect(indexer.handleEvent).toHaveBeenCalledTimes(3);
    expect(sentTopic()).toBe('blog.updated.dlq');
    expect(sentRecord().reason).toBe('transient-exhausted');
    expect(sentRecord().error).toBe('permanent error');

    // Side effect, then offset: never the other way round.
    expect(order).toEqual(['sleep', 'sleep', 'dlq', 'commit']);
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'blog.updated', partition: 1, offset: '201' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ dlq: 1, stalled: 0 });
  });

  it('dead-letters a constraint breach on the first attempt and still commits', async () => {
    controller = buildController({ translateError: translateIndexError });
    indexer.handleEvent.mockRejectedValue(
      Object.assign(
        new Error(
          'duplicate key value violates unique constraint "search_documents_pkey"',
        ),
        { code: '23505' },
      ),
    );

    await controller.onProductUpdated(
      JSON.stringify(envelope()),
      context('61', 2),
    );

    // Redelivery cannot repair a deterministic constraint breach, so the ladder is
    // never walked: no `sleep` in the order, and the handler ran exactly once. That
    // is what keeps the partition inside its broker session — the outage this
    // prevents was a 31s ladder outrunning a 30s session timeout.
    expect(indexer.handleEvent).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['dlq', 'commit']);
    expect(sentTopic()).toBe('product.updated.dlq');
    expect(sentRecord().reason).toBe(INDEX_CONSTRAINT_VIOLATION);
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'product.updated', partition: 2, offset: '62' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ dlq: 1, stalled: 0 });
  });

  it('does NOT commit when the dead letter itself fails', async () => {
    indexer.handleEvent.mockRejectedValue(new Error('processing failure'));
    producer.send.mockRejectedValue(new Error('dlq broker unavailable'));

    await expect(
      controller.onProductImported(
        JSON.stringify(envelope('product.imported')),
        context('50'),
      ),
    ).rejects.toBeInstanceOf(KafkaConsumerStalledError);

    expect(commitOffsets).not.toHaveBeenCalled();
    expect(metrics.snapshot()).toMatchObject({ dlq: 0, stalled: 1 });
  });

  it('does not commit a malformed JSON offset when the DLQ write fails', async () => {
    producer.send.mockRejectedValue(new Error('dlq broker unavailable'));

    await expect(
      controller.onProductUpdated('{oops', context('7', 0, null)),
    ).rejects.toBeInstanceOf(KafkaConsumerStalledError);

    expect(commitOffsets).not.toHaveBeenCalled();
    // The counter follows the write, so a failed write is not counted as DLQed.
    expect(metrics.snapshot()).toMatchObject({ invalid: 0, dlq: 0 });
  });

  it('routes each of the four subscribed topics to its own DLQ', async () => {
    const routes: [string, (raw: string, ctx: KafkaContext) => Promise<void>][] =
      [
        ['product.updated', (raw, ctx) => controller.onProductUpdated(raw, ctx)],
        [
          'category.updated',
          (raw, ctx) => controller.onCategoryUpdated(raw, ctx),
        ],
        ['blog.updated', (raw, ctx) => controller.onBlogUpdated(raw, ctx)],
        [
          'product.imported',
          (raw, ctx) => controller.onProductImported(raw, ctx),
        ],
      ];

    for (const [topic, call] of routes) {
      producer.send.mockClear();
      commitOffsets.mockClear();

      await call('{]', context('1'));

      expect(sentTopic()).toBe(`${topic}.dlq`);
      expect(sentRecord().source).toMatchObject({ topic });
      expect(commitOffsets).toHaveBeenCalledWith([
        { topic, partition: 0, offset: '2' },
      ]);
    }
  });
});
