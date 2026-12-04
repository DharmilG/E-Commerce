import { describe, expect, it, vi } from 'vitest';
import { ProcessedEventsStore } from '@ecom/messaging/nest/consumer';
import type { PoolClient } from 'pg';
import type { CartRepository, CartRow } from '../cart/cart.repository.js';
import { OrderCreatedHandler } from './order-created.handler.js';

const EVENT_ID = '0190a8b0-0000-7000-8000-00000000ca01';
const ORDER_ID = '0190a8b0-0000-7000-8000-00000000ca02';
const USER_ID = '0190a8b0-0000-7000-8000-00000000ca03';

const payload = {
  orderId: ORDER_ID,
  orderNumber: 'ORD-2026-0001',
  userId: USER_ID,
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

const cart = {
  id: '0190a8b0-0000-7000-8000-00000000ca05',
  user_id: USER_ID,
  session_id: null,
  status: 'converted',
} as unknown as CartRow;

describe('OrderCreatedHandler', () => {
  const client = { query: vi.fn() } as unknown as PoolClient;
  let withTransaction: ReturnType<typeof vi.fn>;
  let convertForOrder: ReturnType<typeof vi.fn>;
  let claim: ReturnType<typeof vi.fn>;
  let handler: OrderCreatedHandler;

  beforeEach(() => {
    claim = vi.fn().mockResolvedValue(true);
    convertForOrder = vi.fn().mockResolvedValue(cart);
    withTransaction = vi
      .fn()
      .mockImplementation(
        (action: (connection: PoolClient) => Promise<unknown>) => action(client),
      );

    handler = new OrderCreatedHandler(
      { withTransaction, convertForOrder } as unknown as CartRepository,
      { claim } as unknown as ProcessedEventsStore,
    );
  });

  it('claims the event and converts the cart in one transaction', async () => {
    const outcome = await handler.handle(envelope());

    expect(outcome).toEqual({ kind: 'applied' });
    // The claim runs on the transaction client, never on the pool.
    expect(claim).toHaveBeenCalledWith(client, EVENT_ID, 'order.created');
    expect(convertForOrder).toHaveBeenCalledWith(client, USER_ID);
    // One transaction for both writes.
    expect(withTransaction).toHaveBeenCalledTimes(1);
  });

  it('treats a redelivery as a duplicate and converts nothing', async () => {
    claim.mockResolvedValue(false);

    const outcome = await handler.handle(envelope());

    expect(outcome).toEqual({ kind: 'duplicate', eventId: EVENT_ID });
    expect(convertForOrder).not.toHaveBeenCalled();
  });

  it('ignores an order whose buyer has no active cart, after claiming it', async () => {
    convertForOrder.mockResolvedValue(null);

    const outcome = await handler.handle(envelope());

    // Committed, not dead-lettered: a shopper who never had a cart is ordinary.
    expect(outcome).toEqual({ kind: 'ignored', reason: 'no-active-cart' });
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it('rejects a broken envelope as invalid without touching the database', async () => {
    const outcome = await handler.handle({ id: 'not-a-uuid', payload: {} });

    expect(outcome).toMatchObject({ kind: 'invalid', stage: 'envelope' });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
  });

  it('rejects a broken payload as invalid without opening a transaction', async () => {
    const outcome = await handler.handle(
      envelope({ payload: { ...payload, grandTotal: 'free' } }),
    );

    expect(outcome).toMatchObject({
      kind: 'invalid',
      stage: 'payload',
      error: expect.stringContaining('grandTotal'),
    });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it('ignores an event of another type instead of dead-lettering it', async () => {
    const outcome = await handler.handle(
      envelope({ type: 'order.status.updated' }),
    );

    expect(outcome).toEqual({
      kind: 'ignored',
      reason: 'not-subscribed',
      type: 'order.status.updated',
    });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it('propagates a failure so the claim rolls back with the conversion', async () => {
    convertForOrder.mockRejectedValue(new Error('connection reset'));

    await expect(handler.handle(envelope())).rejects.toThrow('connection reset');

    // The claim was attempted inside the same transaction the failure aborted,
    // so nothing commits: the redelivery retries the whole unit of work.
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it('never converts a cart that belongs to another user', async () => {
    // `convertForOrder` matches on user_id, so this is what the handler has to
    // hold it to: the buyer's own id, taken from the payload.
    await handler.handle(
      envelope({
        payload: { ...payload, userId: '0190a8b0-0000-7000-8000-00000000ca99' },
      }),
    );

    expect(convertForOrder).toHaveBeenCalledWith(
      client,
      '0190a8b0-0000-7000-8000-00000000ca99',
    );
  });
});
