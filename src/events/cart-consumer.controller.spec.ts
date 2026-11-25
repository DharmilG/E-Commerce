import { describe, expect, it, vi } from 'vitest';
import type { KafkaContext } from '@nestjs/microservices';
import {
  ConsumerMetrics,
  KafkaDlqPublisher,
  RecordingLogger,
  type KafkaProducerLike,
} from '@ecom/messaging';
import { KafkaConsumerStalledError, KafkaEventHandler } from '@ecom/messaging/nest/consumer';
import { CartConsumerController } from './cart-consumer.controller.js';
import { createOrderCreatedHandler } from './events.module.js';
import type { OrderCreatedHandler } from './order-created.handler.js';

const EVENT_ID = '0190a8b0-0000-7000-8000-00000000ca01';

const payload = {
  orderId: '0190a8b0-0000-7000-8000-00000000ca02',
  orderNumber: 'ORD-2026-0001',
  userId: '0190a8b0-0000-7000-8000-00000000ca03',
  grandTotal: 129.98,
  itemsCount: 2,
  reservationId: '0190a8b0-0000-7000-8000-00000000ca04',
  createdAt: '2026-10-31T10:00:00.000Z',
};

const envelope = (overrides: Record<string, unknown> = {}) => ({
  id: EVENT_ID,
  type: 'order.created',
  version: 1,
  producer: 'order-svc',
  timestamp: '2026-10-31T10:00:01.000Z',
  idempotencyKey: EVENT_ID,
  payload,
  ...overrides,
});

/**
 * The protocol itself is tested in `@ecom/messaging`. What is asserted here is
 * that cart-svc is wired to it correctly: one route on `order.created`, its own
 * DLQ name, and the order of side effect → counter → offset.
 */
describe('CartConsumerController', () => {
  const order: string[] = [];
  let handle: ReturnType<typeof vi.fn>;
  let metrics: ConsumerMetrics;
  let producer: {
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    send: ReturnType<typeof vi.fn>;
  };
  let commitOffsets: ReturnType<typeof vi.fn>;
  let controller: CartConsumerController;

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

  const sentTopic = (): string => {
    const [request] = producer.send.mock.calls[0] as [{ topic: string }];
    return request.topic;
  };

  const sentRecord = (): Record<string, unknown> => {
    const [request] = producer.send.mock.calls[0] as [
      { topic: string; messages: { value: string }[] },
    ];
    return JSON.parse(request.messages[0]!.value) as Record<string, unknown>;
  };

  beforeEach(() => {
    order.length = 0;
    handle = vi.fn().mockResolvedValue({ kind: 'applied' });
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

    const dlq = new KafkaDlqPublisher({
      brokers: ['localhost:9092'],
      clientId: 'cart-svc-test',
      producer: producer as KafkaProducerLike,
      clock: () => new Date('2026-10-31T12:00:00.000Z'),
    });

    const handler = new KafkaEventHandler({
      dlq,
      metrics,
      logger: new RecordingLogger(),
      maxRetries: 2,
      retryDelaysMs: [1, 2],
      sleep: async () => {
        order.push('sleep');
      },
    });

    controller = new CartConsumerController(handler, {
      handle,
    } as unknown as OrderCreatedHandler);
  });

  it('converts the cart, commits the next offset, and counts it', async () => {
    await controller.onOrderCreated(JSON.stringify(envelope()), context('42'));

    expect(handle).toHaveBeenCalledWith(envelope());
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'order.created', partition: 0, offset: '43' },
    ]);
    expect(producer.send).not.toHaveBeenCalled();
    expect(metrics.snapshot()).toMatchObject({ accepted: 1, dlq: 0 });
  });

  it('routes malformed JSON to order.created.dlq and commits the offset', async () => {
    await controller.onOrderCreated('not-valid-json{[[[', context('10', 0, null));

    expect(handle).not.toHaveBeenCalled();
    expect(sentTopic()).toBe('order.created.dlq');

    const record = sentRecord();
    expect(record.reason).toBe('invalid-json');
    expect(record.rawValue).toBe('not-valid-json{[[[');
    expect(record.source).toEqual({
      topic: 'order.created',
      partition: 0,
      offset: '10',
    });

    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'order.created', partition: 0, offset: '11' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ invalid: 1, dlq: 1 });
  });

  it('routes an invalid payload to the DLQ without retrying', async () => {
    handle.mockResolvedValue({
      kind: 'invalid',
      stage: 'payload',
      error: 'grandTotal: expected number',
    });

    await controller.onOrderCreated(JSON.stringify(envelope()), context('70', 2));

    // A malformed payload can never succeed, so it must not enter the ladder.
    expect(handle).toHaveBeenCalledTimes(1);
    expect(producer.send).toHaveBeenCalledTimes(1);
    expect(sentRecord().reason).toBe('invalid-payload');
    expect(sentRecord().error).toBe('grandTotal: expected number');
    expect(sentRecord().originalPayload).toMatchObject({
      type: 'order.created',
    });
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'order.created', partition: 2, offset: '71' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ invalid: 1, dlq: 1 });
  });

  it('labels an envelope-stage rejection as invalid-envelope', async () => {
    handle.mockResolvedValue({
      kind: 'invalid',
      stage: 'envelope',
      error: 'producer: Required',
    });

    await controller.onOrderCreated(JSON.stringify({ id: 'x' }), context('5'));

    expect(sentRecord().reason).toBe('invalid-envelope');
  });

  it('commits a no-active-cart event with a counter and no DLQ write', async () => {
    handle.mockResolvedValue({ kind: 'ignored', reason: 'no-active-cart' });

    await controller.onOrderCreated(JSON.stringify(envelope()), context('31', 1));

    expect(producer.send).not.toHaveBeenCalled();
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'order.created', partition: 1, offset: '32' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ ignored: 1, dlq: 0 });
  });

  it('commits a duplicate without converting again', async () => {
    handle.mockResolvedValue({ kind: 'duplicate', eventId: EVENT_ID });

    await controller.onOrderCreated(JSON.stringify(envelope()), context('80'));

    expect(producer.send).not.toHaveBeenCalled();
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'order.created', partition: 0, offset: '81' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ duplicate: 1, accepted: 0 });
  });

  it('retries on failure and succeeds on a subsequent attempt', async () => {
    handle
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockResolvedValueOnce({ kind: 'applied' });

    await controller.onOrderCreated(JSON.stringify(envelope()), context('99'));

    expect(handle).toHaveBeenCalledTimes(2);
    expect(producer.send).not.toHaveBeenCalled();
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'order.created', partition: 0, offset: '100' },
    ]);
  });

  it('exhausts retries, dead-letters, and only then commits', async () => {
    handle.mockRejectedValue(new Error('permanent error'));

    await controller.onOrderCreated(
      JSON.stringify(envelope()),
      context('200', 1, 'b-1'),
    );

    expect(handle).toHaveBeenCalledTimes(3);
    expect(sentRecord().reason).toBe('transient-exhausted');
    expect(sentRecord().error).toBe('permanent error');

    // Side effect, then offset: never the other way round.
    expect(order).toEqual(['sleep', 'sleep', 'dlq', 'commit']);
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'order.created', partition: 1, offset: '201' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ dlq: 1, stalled: 0 });
  });

  it('does NOT commit when the dead letter itself fails', async () => {
    handle.mockRejectedValue(new Error('processing failure'));
    producer.send.mockRejectedValue(new Error('dlq broker unavailable'));

    await expect(
      controller.onOrderCreated(JSON.stringify(envelope()), context('50')),
    ).rejects.toBeInstanceOf(KafkaConsumerStalledError);

    expect(commitOffsets).not.toHaveBeenCalled();
    expect(metrics.snapshot()).toMatchObject({ dlq: 0, stalled: 1 });
  });

  it('does not commit a malformed JSON offset when the DLQ write fails', async () => {
    producer.send.mockRejectedValue(new Error('dlq broker unavailable'));

    await expect(
      controller.onOrderCreated('{oops', context('7', 0, null)),
    ).rejects.toBeInstanceOf(KafkaConsumerStalledError);

    expect(commitOffsets).not.toHaveBeenCalled();
    // The counter follows the write, so a failed write is not counted as DLQed.
    expect(metrics.snapshot()).toMatchObject({ invalid: 0, dlq: 0 });
  });
});

/**
 * The production module's ladder, not the short one the controller specs use.
 * A ladder that outlives the broker session gets the member evicted mid-sleep,
 * and UNKNOWN_MEMBER_ID then blocks both the dead letter and the commit.
 */
describe('order.created retry budget', () => {
  it('bounds the ladder to four sleeps inside the 45s session', async () => {
    const sleeps: number[] = [];
    const order: string[] = [];
    const metrics = new ConsumerMetrics();
    const commitOffsets = vi.fn().mockImplementation(() => {
      order.push('commit');
      return Promise.resolve();
    });
    const producer = {
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn().mockResolvedValue(undefined),
      send: vi.fn().mockImplementation(() => {
        order.push('dlq');
        return Promise.resolve({});
      }),
    };
    const dlq = new KafkaDlqPublisher({
      brokers: ['localhost:9092'],
      clientId: 'cart-svc-budget-test',
      producer: producer as KafkaProducerLike,
      clock: () => new Date('2026-10-31T12:00:00.000Z'),
    });
    const handler = createOrderCreatedHandler(dlq, metrics, {
      sleep: async (ms: number) => {
        sleeps.push(ms);
        order.push('sleep');
      },
    });
    const handle = vi.fn().mockRejectedValue(new Error('connection reset'));
    const controller = new CartConsumerController(handler, {
      handle,
    } as unknown as OrderCreatedHandler);
    const ctx = {
      getMessage: () => ({ offset: '300', key: null }),
      getPartition: () => 0,
      getConsumer: () => ({ commitOffsets }),
    } as unknown as KafkaContext;

    await controller.onOrderCreated(JSON.stringify(envelope()), ctx);

    expect(sleeps).toEqual([1000, 2000, 4000, 8000]);
    expect(sleeps.reduce((a, b) => a + b, 0)).toBe(15_000);
    expect(handle).toHaveBeenCalledTimes(5);
    expect(order).toEqual(['sleep', 'sleep', 'sleep', 'sleep', 'dlq', 'commit']);
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'order.created', partition: 0, offset: '301' },
    ]);
    expect(metrics.snapshot()).toMatchObject({ dlq: 1, stalled: 0 });
  });
});
