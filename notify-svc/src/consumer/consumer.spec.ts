import { describe, expect, it, vi } from 'vitest';
import type { KafkaContext } from '@nestjs/microservices';
import { ConsumerMetrics, KafkaDlqPublisher, type RelayLogger } from '@ecom/messaging';
import { CONSUMER_GROUP_ID } from './consumer-runtime.js';
import { NotifyConsumerController } from './notify-consumer.controller.js';
import { NotifyEventHandler } from './handlers.js';
import { createNotifyEventHandler } from './events.module.js';
import type { NotifyTaskPublisher } from './task-publisher.js';

vi.mock('../db/pool.js', () => ({ getPool: vi.fn() }));
import { getPool } from '../db/pool.js';

const NOW = '2026-11-25T10:00:00.000Z';
const ID = '0190a8b0-0000-7000-8000-000000000c01';
const USER = '0190a8b0-0000-7000-8000-000000000c02';
const ORDER = '0190a8b0-0000-7000-8000-000000000c03';
const CART = '0190a8b0-0000-7000-8000-000000000c04';

// Contracts 2.0.0 accepts only the canonical envelope: version and
// idempotencyKey are mandatory and topic/eventType no longer exist.
const envelope = (type: string, payload: Record<string, unknown>) => ({
  id: ID,
  type,
  version: 1,
  producer: 'test',
  timestamp: NOW,
  idempotencyKey: `event:${ID}`,
  payload,
});

const payloads = {
  'order.created': {
    orderId: ORDER,
    orderNumber: 'ORD-1',
    userId: USER,
    grandTotal: 10,
    itemsCount: 1,
    reservationId: '',
    createdAt: NOW,
  },
  'cart.abandoned': {
    cartId: CART,
    userId: USER,
    sessionId: 's-1',
    itemsCount: 1,
    subtotal: 10,
    lastActivityAt: NOW,
    abandonedAt: NOW,
  },
  'user.registered': { userId: USER, registeredAt: NOW },
  'order.status.updated': {
    orderId: ORDER,
    orderNumber: 'ORD-1',
    from: 'confirmed',
    to: 'shipped',
    timestamp: NOW,
  },
};

const silentLogger: RelayLogger = {
  debug: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const setup = () => {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('INSERT INTO notify.processed_events')) return { rows: [{}] };
    return { rows: [] };
  });
  const release = vi.fn();
  vi.mocked(getPool).mockReturnValue({
    connect: vi.fn(async () => ({ query, release })),
  } as never);

  const enqueue = vi.fn(async () => ({}));
  const tasks = { enqueue } as unknown as NotifyTaskPublisher;
  const handler = new NotifyEventHandler(tasks);
  return { handler, enqueue, query, release };
};

describe('notify event-to-job mapping', () => {
  it.each([
    ['order.created', 'order-confirmation', ORDER],
    ['cart.abandoned', 'cart-abandoned', CART],
    ['user.registered', 'welcome', USER],
    ['order.status.updated', 'status-update', ORDER],
  ] as const)('maps %s to one %s job', async (topic, template, aggregateId) => {
    const s = setup();
    expect(await s.handler.handle(envelope(topic, payloads[topic]))).toEqual({
      kind: 'applied',
    });
    expect(s.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ template, idempotencyKey: `event:${ID}` }),
    );
    expect(s.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO notify.email_logs'),
      expect.arrayContaining([template, `event:${ID}`, aggregateId]),
    );
    expect(s.release).toHaveBeenCalledTimes(1);
  });

  it('claims the event and writes the log before enqueueing', async () => {
    const s = setup();
    await s.handler.handle(envelope('order.created', payloads['order.created']));
    const sqls = s.query.mock.calls.map(([sql]: [string]) => sql);
    expect(sqls[0]).toContain('BEGIN');
    expect(sqls[1]).toContain('INSERT INTO notify.processed_events');
    expect(sqls[2]).toContain('INSERT INTO notify.email_logs');
    expect(sqls[3]).toContain('COMMIT');
    expect(s.enqueue).toHaveBeenCalledTimes(1);
  });

  it('treats a lost claim as a duplicate and enqueues nothing', async () => {
    const s = setup();
    s.query.mockImplementation(async () => ({ rows: [] }));
    expect(await s.handler.handle(envelope('order.created', payloads['order.created']))).toEqual({
      kind: 'duplicate',
      eventId: ID,
    });
    expect(s.enqueue).not.toHaveBeenCalled();
  });

  it('dead-letters a bad payload on the first attempt', async () => {
    const s = setup();
    const outcome = await s.handler.handle(
      envelope('order.created', { ...payloads['order.created'], orderId: 'not-a-uuid' }),
    );
    expect(outcome).toEqual(expect.objectContaining({ kind: 'invalid', stage: 'payload' }));
    expect(s.enqueue).not.toHaveBeenCalled();
    expect(s.query).not.toHaveBeenCalled();
  });

  it('commits a type it does not subscribe to', async () => {
    const s = setup();
    expect(await s.handler.handle(envelope('cms.updated', {}))).toEqual(
      expect.objectContaining({ kind: 'ignored' }),
    );
    expect(s.enqueue).not.toHaveBeenCalled();
  });

  it('rejects a 1.x envelope rather than defaulting its missing fields', async () => {
    const s = setup();
    const legacy = envelope('order.created', payloads['order.created']) as Record<string, unknown>;
    delete legacy.version;
    delete legacy.idempotencyKey;
    legacy.topic = legacy.type;
    expect(await s.handler.handle(legacy)).toEqual(
      expect.objectContaining({ kind: 'invalid', stage: 'envelope' }),
    );
    expect(s.enqueue).not.toHaveBeenCalled();
    expect(s.query).not.toHaveBeenCalled();
  });

  it('compensates the claim when SQS refuses the job', async () => {
    const s = setup();
    s.enqueue.mockRejectedValueOnce(new Error('sqs down'));
    await expect(
      s.handler.handle(envelope('order.created', payloads['order.created'])),
    ).rejects.toThrow('sqs down');
    const sqls = s.query.mock.calls.map(([sql]: [string]) => sql);
    expect(sqls).toContain('DELETE FROM notify.processed_events WHERE event_id = $1');
    expect(sqls).toContain('DELETE FROM notify.email_logs WHERE idempotency_key = $1');
  });
});

describe('notify consumer protocol', () => {
  it('runs on one group named exactly notify-svc', () => {
    expect(CONSUMER_GROUP_ID).toBe('notify-svc');
  });

  it('bounds the ladder to four sleeps inside the 45s session', async () => {
    const sleeps: number[] = [];
    const order: string[] = [];
    const commitOffsets = vi.fn().mockImplementation(() => {
      order.push('commit');
      return Promise.resolve();
    });
    const send = vi.fn().mockImplementation(() => {
      order.push('dlq');
      return Promise.resolve({});
    });
    const dlq = new KafkaDlqPublisher({
      brokers: ['localhost:9092'],
      clientId: 'test-dlq',
      producer: {
        connect: vi.fn().mockResolvedValue(undefined),
        disconnect: vi.fn().mockResolvedValue(undefined),
        send,
      } as never,
      clock: () => new Date(NOW),
    });
    const events = createNotifyEventHandler(dlq, new ConsumerMetrics(), {
      logger: silentLogger,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        order.push('sleep');
      },
    });
    const failing = { handle: vi.fn().mockRejectedValue(new Error('database down')) };
    const controller = new NotifyConsumerController(events, failing as never);
    const ctx = {
      getMessage: () => ({ offset: '10', key: null }),
      getPartition: () => 0,
      getConsumer: () => ({ commitOffsets }),
    } as unknown as KafkaContext;

    await controller.onCartAbandoned(
      JSON.stringify(envelope('cart.abandoned', payloads['cart.abandoned'])),
      ctx,
    );

    expect(sleeps).toEqual([1000, 2000, 4000, 8000]);
    expect(sleeps.reduce((a, b) => a + b, 0)).toBe(15_000);
    expect(failing.handle).toHaveBeenCalledTimes(5);
    expect(order).toEqual(['sleep', 'sleep', 'sleep', 'sleep', 'dlq', 'commit']);
    expect(commitOffsets).toHaveBeenCalledWith([
      { topic: 'cart.abandoned', partition: 0, offset: '11' },
    ]);
  });
});
