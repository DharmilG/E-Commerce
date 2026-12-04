import {
  eventEnvelopeSchema,
  productImportedPayloadSchema,
} from '@ecom/contracts';
import { PostgresOutboxStore, type Queryable } from '@ecom/messaging';
import { describe, expect, it, vi } from 'vitest';
import { ImportOutbox } from './import-outbox.js';

const payload = productImportedPayloadSchema.parse({
  productId: '0190a8b0-0000-7000-8000-000000000f01',
  sku: 'SKU-1',
  name: 'Linen Shirt',
  slug: 'linen-shirt',
  price: '19.99',
  status: 'active',
  updatedAt: '2026-11-26T00:00:00.000Z',
});

describe('ImportOutbox', () => {
  it('persists a canonical 2.0.0 envelope with no 1.x aliases', async () => {
    const query = vi.fn(async (_sql: string, _values?: readonly unknown[]) => ({
      rows: [],
    }));
    const release = vi.fn();
    const pool = { query, connect: async () => ({ query, release }) };
    const store = new PostgresOutboxStore({
      pool: () => pool,
      schema: 'import',
      producer: 'import-svc',
    });
    const outbox = new ImportOutbox(store);
    const client = { query } as unknown as Queryable;

    const id = await outbox.record(client, payload, new Date(payload.updatedAt));

    expect(query.mock.calls).toHaveLength(1);
    const [statement, values] = query.mock.calls[0] as [string, unknown[]];
    expect(statement).toContain('INSERT INTO "import"."outbox"');
    const envelope = JSON.parse(values[4] as string) as Record<string, unknown>;

    // 2.0.0 is strict: the old topic/eventType aliases would fail this parse.
    expect(eventEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(envelope).toMatchObject({
      id,
      type: 'product.imported',
      version: 1,
      idempotencyKey: id,
      producer: 'import-svc',
      timestamp: payload.updatedAt,
      payload,
    });
    expect(envelope).not.toHaveProperty('topic');
    expect(envelope).not.toHaveProperty('eventType');

    // The row columns used by the relay and the 002 checks still agree.
    expect(values[0]).toBe(id);
    expect(values[3]).toBe('product.imported');
  });
});
