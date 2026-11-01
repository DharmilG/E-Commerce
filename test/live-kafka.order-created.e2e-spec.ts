import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Kafka, type Producer } from 'kafkajs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseEventPayload } from '@ecom/contracts';
import { FIXTURE_PRODUCTS } from '../src/cart/catalog.fixture.js';
import { closePool, getPool } from '../src/db/pool.js';

if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile();
}

const RUN_LIVE = process.env.RUN_KAFKA_E2E === '1';

// The e2e config switches the consumer off for every file, and this one needs it
// on, so the flag has to be set *before* `AppModule` is imported: the Joi
// validation and `ConfigModule.forRoot()` capture the environment while that
// module is evaluated. Hence the dynamic import inside `beforeAll`.
if (RUN_LIVE) {
  process.env.KAFKA_CONSUMER_ENABLED = 'true';
}

const RUN_ID = randomUUID().slice(0, 8);
const ORDER_TOPIC = 'order.created';
/** Time for the new group to join and settle on its start offset. */
const GROUP_SETTLE_MS = 3000;
const EVENT_ID = randomUUID();

function brokers(): string[] {
  return (process.env.KAFKA_BROKERS ?? 'localhost:9092')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
}

/**
 * The live proof for `ca-009`: a record published to the real broker is
 * consumed by the Nest Kafka transport under group `cart-svc`, the cart is
 * converted, and the event id is claimed exactly once.
 *
 * Skipped unless `RUN_KAFKA_E2E=1`, so the default `pnpm test:e2e` needs no
 * broker. `order-created.e2e-spec.ts` covers the same handler without one; what
 * only this suite can show is that the transport subscribes to `order.created`
 * as `cart-svc` and commits its offset.
 */
describe.runIf(RUN_LIVE)('cart consumer over a real broker (live)', () => {
  let app: INestApplication;
  let producer: Producer;

  const userId = randomUUID();
  let cartId: string;

  beforeAll(async () => {
    await assertBrokerReady(ORDER_TOPIC);

    const { AppModule } = await import('../src/app.module.js');
    const { CATALOG_CLIENT } = await import('../src/cart/catalog.client.js');
    const { FixtureCatalogClient } = await import(
      '../src/cart/catalog.fixture.js'
    );
    const { startEventConsumer } = await import(
      '../src/events/consumer-runtime.js'
    );

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CATALOG_CLIENT)
      .useClass(FixtureCatalogClient)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    // Joins group `cart-svc` on the Nest transport. Awaited here — unlike
    // `main.ts`, which must not block HTTP on a broker — because every
    // assertion below depends on the consumer being connected.
    const started = await startEventConsumer(app, app.get(ConfigService));
    expect(started).toBe(true);

    const kafka = new Kafka({
      clientId: `cart-svc-live-producer-${RUN_ID}`,
      brokers: brokers(),
      connectionTimeout: 5000,
    });
    producer = kafka.producer();
    await producer.connect();
  }, 90_000);

  afterAll(async () => {
    if (producer) {
      await producer.disconnect();
    }

    await cleanup();

    if (app) {
      await app.close();
    }
    await closePool();
  }, 90_000);

  it('converts the cart of a consumed order and commits its offset', async () => {
    cartId = await seedCart();

    // A group with no committed offsets resets to "latest", so a record
    // produced before the join settles is never delivered to it.
    await delay(GROUP_SETTLE_MS);
    await publishOrderCreated();

    const claim = await waitForRow(
      `SELECT event_id, topic FROM cart.processed_events WHERE event_id = $1`,
      EVENT_ID,
      'the consumer never claimed the order.created event',
    );
    expect(claim.topic).toBe(ORDER_TOPIC);

    const cart = await waitForRow(
      `SELECT id, status FROM cart.carts WHERE id = $1`,
      cartId,
      'the consumer never converted the cart',
    );
    expect(cart.status).toBe('converted');

    const { rows } = await getPool().query<{ count: string }>(
      `SELECT count(*) AS count FROM cart.outbox WHERE aggregate_id = $1`,
      [cartId],
    );
    expect(Number(rows[0]!.count)).toBe(1);
  }, 90_000);

  async function publishOrderCreated(): Promise<void> {
    // Built through the contract so this suite cannot drift from the producer.
    const payload = parseEventPayload(ORDER_TOPIC, {
      orderId: randomUUID(),
      orderNumber: `ORD-2026-${RUN_ID}`,
      userId,
      grandTotal: 159.98,
      itemsCount: 2,
      reservationId: randomUUID(),
      createdAt: new Date().toISOString(),
    });

    await producer.send({
      topic: ORDER_TOPIC,
      acks: -1,
      messages: [
        {
          key: userId,
          value: JSON.stringify({
            id: EVENT_ID,
            type: ORDER_TOPIC,
            producer: 'order-svc',
            timestamp: new Date().toISOString(),
            payload,
          }),
          headers: { 'x-event-id': EVENT_ID, 'x-event-type': ORDER_TOPIC },
        },
      ],
    });
  }

  async function waitForRow(
    sql: string,
    value: string,
    failure: string,
  ): Promise<Record<string, unknown>> {
    const deadline = Date.now() + 30_000;

    while (Date.now() < deadline) {
      const { rows } = await getPool().query(sql, [value]);
      if (rows.length > 0) {
        return rows[0] as Record<string, unknown>;
      }
      await delay(500);
    }

    throw new Error(failure);
  }

  async function seedCart(): Promise<string> {
    const { rows } = await getPool().query<{ id: string }>(
      `INSERT INTO cart.carts (user_id) VALUES ($1) RETURNING id`,
      [userId],
    );
    const id = rows[0]!.id;

    await getPool().query(
      `INSERT INTO cart.cart_items
         (cart_id, product_id, qty, unit_price, product_name)
       VALUES ($1, $2, 2, 79.99, $3)`,
      [id, FIXTURE_PRODUCTS[0].productId, 'Live Fixture Tee'],
    );

    return id;
  }

  async function cleanup(): Promise<void> {
    await getPool().query(
      `DELETE FROM cart.processed_events WHERE event_id = $1`,
      [EVENT_ID],
    );

    if (cartId) {
      await getPool().query(`DELETE FROM cart.outbox WHERE aggregate_id = $1`, [
        cartId,
      ]);
    }

    await getPool().query(`DELETE FROM cart.carts WHERE user_id = $1`, [userId]);
  }
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fail with an actionable message rather than a kafkajs timeout. */
async function assertBrokerReady(topic: string): Promise<void> {
  const admin = new Kafka({
    clientId: `cart-svc-live-admin-${RUN_ID}`,
    brokers: brokers(),
    connectionTimeout: 5000,
  }).admin();
  const endpoint = brokers().join(', ');

  try {
    await admin.connect();
  } catch (error) {
    throw new Error(
      `ecom-kafka is not reachable at ${endpoint} (${
        (error as Error).message
      }). Start it with \`docker compose up -d ecom-kafka\`.`,
    );
  }

  try {
    const topics = await admin.listTopics();
    if (!topics.includes(topic)) {
      throw new Error(
        `topic '${topic}' is missing at ${endpoint}. Provision it with ` +
          '`ecom-infra/scripts/provision-topics.mjs`.',
      );
    }
  } finally {
    await admin.disconnect();
  }
}
