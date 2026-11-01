import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { CATALOG_CLIENT } from './../src/cart/catalog.client.js';
import { FixtureCatalogClient } from './../src/cart/catalog.fixture.js';
import { closePool, getPool } from './../src/db/pool.js';
import { OrderCreatedHandler } from './../src/events/order-created.handler.js';
import {
  cartOutboxRowsFor,
  cartUpdatedPayload,
  deleteCartOutbox,
} from './outbox.helpers.js';

if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile();
}

const ORDER_TOPIC = 'order.created';

/**
 * `ca-009` end to end: the handler the consumer controller calls, against the
 * real database.
 *
 * The controller and the shared protocol live in their own specs; what matters
 * here is the transaction. A converted cart, exactly one `cart.outbox` row and
 * exactly one `cart.processed_events` row have to appear together â€” and a
 * redelivery of the same event id has to write none of them twice.
 */
describe('order.created consumer (e2e)', () => {
  let app: INestApplication<App>;
  let handler: OrderCreatedHandler;
  let pool: Pool;

  /** Everything this suite mutates, so the assertions and teardown can scope. */
  const userIds: string[] = [];
  const cartIds: string[] = [];
  const eventIds: string[] = [];

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CATALOG_CLIENT)
      .useClass(FixtureCatalogClient)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    handler = app.get(OrderCreatedHandler);
    pool = getPool();
  });

  afterAll(async () => {
    if (pool) {
      await deleteCartOutbox(pool, cartIds);
      if (eventIds.length > 0) {
        await pool.query(
          `DELETE FROM cart.processed_events WHERE event_id = ANY($1::text[])`,
          [eventIds],
        );
      }
      if (userIds.length > 0) {
        await pool.query(`DELETE FROM cart.carts WHERE user_id = ANY($1::uuid[])`, [
          userIds,
        ]);
      }
    }

    if (app) {
      await app.close();
    }
    await closePool();
  });

  it('converts the cart, records one event, and claims the event id', async () => {
    const userId = await seedCart('Fixture Tee', 2);
    const event = orderCreated(userId);

    await expect(handler.handle(event)).resolves.toEqual({ kind: 'applied' });

    const cart = await cartRow(cartIds.at(-1)!);
    expect(cart.status).toBe('converted');

    const outbox = await cartOutboxRowsFor(pool, [cart.id]);
    expect(outbox).toHaveLength(1);
    expect(cartUpdatedPayload(outbox[0]!)).toMatchObject({
      cartId: cart.id,
      userId,
      status: 'converted',
      totals: { itemCount: 2, lineCount: 1 },
    });

    expect(await claimCount(event.id)).toBe(1);
  });

  it('writes neither a second event nor a second claim on replay', async () => {
    const userId = await seedCart('Replay Mug', 1);
    const event = orderCreated(userId);

    await handler.handle(event);
    const cart = await cartRow(cartIds.at(-1)!);
    const afterFirst = await cartOutboxRowsFor(pool, [cart.id]);

    await expect(handler.handle(event)).resolves.toEqual({
      kind: 'duplicate',
      eventId: event.id,
    });

    expect(await cartOutboxRowsFor(pool, [cart.id])).toHaveLength(
      afterFirst.length,
    );
    expect(afterFirst).toHaveLength(1);
    expect(await claimCount(event.id)).toBe(1);
  });

  it('commits the claim but records nothing when the buyer had no cart', async () => {
    const strangerId = randomUUID();
    userIds.push(strangerId);
    const event = orderCreated(strangerId);

    // Committed, not dead-lettered: a shopper who never had a cart is ordinary,
    // and a redelivery must not retry it forever.
    await expect(handler.handle(event)).resolves.toEqual({
      kind: 'ignored',
      reason: 'no-active-cart',
    });

    expect(await claimCount(event.id)).toBe(1);
  });

  it('leaves another shopperâ€™s active cart alone', async () => {
    const buyerId = await seedCart('Buyer Tee', 1);
    const bystanderId = await seedCart('Bystander Tee', 3);
    const bystanderCartId = cartIds.at(-1)!;

    await expect(handler.handle(orderCreated(buyerId))).resolves.toEqual({
      kind: 'applied',
    });

    const bystander = await cartRow(bystanderCartId);
    expect(bystander.status).toBe('active');
    expect(await cartOutboxRowsFor(pool, [bystanderCartId])).toHaveLength(0);
    expect(bystander.user_id).toBe(bystanderId);
  });

  async function claimCount(eventId: string): Promise<number> {
    const { rows } = await pool.query<{ count: string; topic: string }>(
      `SELECT count(*) AS count, min(topic) AS topic
         FROM cart.processed_events
        WHERE event_id = $1`,
      [eventId],
    );

    const count = Number(rows[0]!.count);
    if (count > 0) {
      expect(rows[0]!.topic).toBe(ORDER_TOPIC);
    }
    return count;
  }

  async function cartRow(cartId: string) {
    const { rows } = await pool.query<{
      id: string;
      user_id: string | null;
      status: string;
    }>(`SELECT id, user_id, status FROM cart.carts WHERE id = $1`, [cartId]);
    return rows[0]!;
  }

  async function seedCart(name: string, qty: number): Promise<string> {
    const userId = randomUUID();
    userIds.push(userId);

    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO cart.carts (user_id) VALUES ($1) RETURNING id`,
      [userId],
    );
    const cartId = rows[0]!.id;
    cartIds.push(cartId);

    await pool.query(
      `INSERT INTO cart.cart_items
         (cart_id, product_id, qty, unit_price, product_name, added_at)
       VALUES ($1, $2, $3, 79.99, $4, now() - interval '2 hours')`,
      [cartId, randomUUID(), qty, name],
    );

    return userId;
  }

  function orderCreated(userId: string) {
    const id = randomUUID();
    eventIds.push(id);

    return {
      id,
      type: ORDER_TOPIC,
      producer: 'order-svc',
      timestamp: new Date().toISOString(),
      payload: {
        orderId: randomUUID(),
        orderNumber: `ORD-2026-${id.slice(0, 8)}`,
        userId,
        grandTotal: 159.98,
        itemsCount: 2,
        reservationId: randomUUID(),
        createdAt: new Date().toISOString(),
      },
    };
  }
});
