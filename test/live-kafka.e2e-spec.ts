import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { Kafka, type Producer } from 'kafkajs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp, configureEventConsumer } from '../src/app.setup.js';
import { closePool, getPool } from '../src/db/pool.js';
import { DEFAULT_INTERNAL_SERVICE_KEY } from '../src/auth/guards/service-key.guard.js';

if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile();
}

const RUN_LIVE = process.env.RUN_KAFKA_E2E === '1';

// The suite disables the consumer for every other file; this one needs it on.
// It has to be set *before* `AppModule` is imported, because
// `ConfigModule.forRoot()` is called while that module is being evaluated and
// captures the environment right there — which is why `AppModule` is imported
// dynamically inside `beforeAll` rather than at the top of this file.
if (RUN_LIVE) {
  process.env.KAFKA_CONSUMER_ENABLED = 'true';
}

const RUN_ID = randomUUID().slice(0, 8);
/** Time for the new group to join and settle on its start offset. */
const GROUP_SETTLE_MS = 3000;
const PREFIX = `0190a8b0-0000-7000-8000-0000${RUN_ID.slice(0, 6)}`;
const PRODUCT_ID = `${PREFIX}01`;
const EVENT_ID = `${PREFIX}02`;

function brokers(): string[] {
  return (process.env.KAFKA_BROKERS ?? 'localhost:9092')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
}

/**
 * The live proof for `srch-002`: a record published to the real broker is
 * consumed by the Nest Kafka transport under group `search-svc`, indexed, and
 * its offset committed — which is only observable because
 * `GET /consumer-stats` reports the last commit.
 *
 * Skipped unless `RUN_KAFKA_E2E=1`, so the default `pnpm test:e2e` needs no
 * broker.
 */
describe.runIf(RUN_LIVE)('search consumer over a real broker (live)', () => {
  let app: NestExpressApplication;
  let producer: Producer;
  let pool: Pool;

  const envelope = {
    id: EVENT_ID,
    type: 'product.updated',
    producer: 'catalog-svc',
    timestamp: '2026-10-31T10:00:00.000Z',
    payload: {
      productId: PRODUCT_ID,
      name: `Live Delivery ${RUN_ID}`,
      slug: `live-delivery-${RUN_ID}`,
      price: 42.5,
      status: 'active',
      updatedAt: '2026-10-31T10:00:00.000Z',
    },
  };

  beforeAll(async () => {
    await assertBrokerReady('product.updated');

    pool = getPool();
    await cleanup();

    const { AppModule } = await import('../src/app.module.js');
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);
    await app.init();

    // Joins group `search-svc` on the Nest transport. Awaited here — unlike
    // `main.ts`, which must not block HTTP on a broker — because every
    // assertion below depends on the consumer being connected.
    const started = await configureEventConsumer(app, app.get(ConfigService));
    expect(started).toBe(true);

    const kafka = new Kafka({
      clientId: `search-svc-live-producer-${RUN_ID}`,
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
    if (pool) {
      await cleanup();
    }
    if (app) {
      await app.close();
    }
    await closePool();
  }, 90_000);

  it('indexes a record consumed by the Nest transport and commits its offset', async () => {
    // A group with no committed offsets resets to "latest", so a record
    // produced before the join settles is never delivered to it. The other live
    // specs in this repo settle for the same reason.
    await delay(GROUP_SETTLE_MS);
    await publishEvent();

    const processedSql = `SELECT event_id, topic FROM search.processed_events WHERE event_id = $1`;
    let claimed = await findRow(processedSql, EVENT_ID, 15_000);

    if (!claimed) {
      // Same event id, so the republish is harmless however it lands: whichever
      // copy is consumed first claims it and the other is a duplicate.
      await publishEvent();
      claimed = await waitForRow(
        processedSql,
        EVENT_ID,
        'the consumer never claimed the event',
      );
    }

    expect(claimed.topic).toBe('product.updated');

    const document = await waitForRow(
      `SELECT id, title FROM search.search_documents WHERE id = $1`,
      PRODUCT_ID,
      'the consumer never indexed the document',
    );
    expect(document.title).toBe(envelope.payload.name);

    const stats = await waitForStats((body) => {
      const lastCommit = body.lastCommit as { topic?: string } | null;
      return lastCommit?.topic === 'product.updated';
    });

    expect(stats.accepted as number).toBeGreaterThanOrEqual(1);
    expect(stats.commit as number).toBeGreaterThanOrEqual(1);
    expect(stats.stalled as number).toBe(0);
    // The lag gauge samples over its own admin connection on the same group.
    expect(stats).toHaveProperty('totalLag');
  }, 90_000);

  async function waitForStats(
    probe: (body: Record<string, unknown>) => boolean,
  ): Promise<Record<string, unknown>> {
    const deadline = Date.now() + 30_000;

    while (Date.now() < deadline) {
      const response = await request(app.getHttpServer())
        .get('/api/v1/search/internal/consumer-stats')
        .set(
          'x-service-key',
          process.env.INTERNAL_SERVICE_KEY ?? DEFAULT_INTERNAL_SERVICE_KEY,
        );

      if (response.status === 200 && probe(response.body)) {
        return response.body as Record<string, unknown>;
      }
      await delay(500);
    }

    throw new Error(
      'consumer-stats never reported a commit on product.updated',
    );
  }

  async function publishEvent(): Promise<void> {
    await producer.send({
      topic: 'product.updated',
      acks: -1,
      messages: [
        {
          key: PRODUCT_ID,
          value: JSON.stringify(envelope),
          headers: { 'x-event-id': EVENT_ID, 'x-event-type': 'product.updated' },
        },
      ],
    });
  }

  async function waitForRow(
    sql: string,
    value: string,
    failure: string,
  ): Promise<Record<string, unknown>> {
    const row = await findRow(sql, value, 30_000);
    if (!row) {
      throw new Error(failure);
    }
    return row;
  }

  /** Same as `waitForRow`, but a miss is an answer rather than a failure. */
  async function findRow(
    sql: string,
    value: string,
    timeoutMs: number,
  ): Promise<Record<string, unknown> | null> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const { rows } = await pool.query(sql, [value]);
      if (rows.length > 0) {
        return rows[0] as Record<string, unknown>;
      }
      await delay(500);
    }

    return null;
  }

  async function cleanup(): Promise<void> {
    await pool.query(`DELETE FROM search.search_documents WHERE id = $1`, [
      PRODUCT_ID,
    ]);
    await pool.query(`DELETE FROM search.processed_events WHERE event_id = $1`, [
      EVENT_ID,
    ]);
  }
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fail with an actionable message rather than a kafkajs timeout. */
async function assertBrokerReady(topic: string): Promise<void> {
  const admin = new Kafka({
    clientId: `search-svc-live-admin-${RUN_ID}`,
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
