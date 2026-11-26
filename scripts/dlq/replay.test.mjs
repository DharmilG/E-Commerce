import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classify,
  evaluateGuard,
  parseDlqLine,
  reconcile,
  versionAtLeast,
} from './model.mjs';

const canonical = (id, overrides = {}) => ({
  id, type: 'order.created', version: 1, idempotencyKey: id, producer: 'order-svc',
  timestamp: '2026-11-26T00:00:00.000Z', payload: { orderId: id }, ...overrides,
});

describe('inf-006 replay model', () => {
  it('parses console-consumer output and separates legacy envelopes', () => {
    const legacy = parseDlqLine(`Partition:1\tOffset:4\tkey\t${JSON.stringify({
      source: { topic: 'order.created', partition: 1, offset: '4' },
      originalPayload: canonical('a', { topic: 'order.created', eventType: 'order.created' }),
    })}`);
    assert.equal(legacy.legacy, true);
    assert.equal(legacy.canonical, false);
    assert.equal(legacy.eventId, 'a');
    const fresh = parseDlqLine(`Partition:0\tOffset:9\tkey\t${JSON.stringify(canonical('b'))}`);
    assert.equal(fresh.canonical, true);
    assert.equal(fresh.offset, 9);
  });

  it('reconciles read against classifications and rejects dry-run mutations', () => {
    const counters = classify([parseDlqLine(`Partition:0\tOffset:1\tk\t${JSON.stringify(canonical('a'))}`),
      parseDlqLine(`Partition:0\tOffset:2\tk\t${JSON.stringify(canonical('a'))}`)]);
    assert.deepEqual(counters, { read: 2, canonical: 2, legacy: 0, duplicateIds: 1, replayable: 1 });
    assert.equal(reconcile({ ...counters, replayed: 0, committed: 0 }, { dryRun: true }).ok, true);
    assert.equal(reconcile({ ...counters, replayed: 1, committed: 0 }, { dryRun: true }).ok, false);
  });

  it('requires a version with the bounded ladder and a wired budget for every consumer', () => {
    const rows = ['cart-svc', 'catalog-svc', 'notify-svc', 'analytics-svc'].map((name) => ({
      name, version: '0.6.0', budgetMs: 20_000, budgetBytes: true,
    }));
    assert.equal(evaluateGuard(rows).ok, true);
    rows[2] = { ...rows[2], version: '0.3.0' };
    assert.match(evaluateGuard(rows).reasons.join(' '), /notify-svc.*0\.3\.0/);
    rows[2] = { ...rows[2], version: '0.6.0', budgetBytes: false };
    assert.match(evaluateGuard(rows).reasons.join(' '), /not wired to the bounded ladder/);
  });

  it('compares versions numerically', () => {
    assert.equal(versionAtLeast('0.10.0', '0.5.0'), true);
    assert.equal(versionAtLeast('0.4.9', '0.5.0'), false);
  });
});
