import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classify,
  commitWindows,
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
    assert.deepEqual(counters, { read: 2, canonical: 2, legacy: 0, other: 0, duplicateIds: 1, replayable: 1 });
    assert.equal(reconcile({ ...counters, replayed: 0, committed: 0 }, { dryRun: true }).ok, true);
    assert.equal(reconcile({ ...counters, replayed: 1, committed: 0 }, { dryRun: true }).ok, false);
  });

  it('classifies malformed dead letters as other, not canonical or legacy', () => {
    const malformed = parseDlqLine('Partition:0\tOffset:0\tk\t{"foo":1}');
    assert.deepEqual(classify([malformed]), {
      read: 1, canonical: 0, legacy: 0, other: 1, duplicateIds: 0, replayable: 0,
    });
  });

  it('commits only the contiguous settled prefix of each partition', () => {
    const rows = [
      parseDlqLine(`Partition:0\tOffset:0\tk\t${JSON.stringify(canonical('a'))}`),
      parseDlqLine(`Partition:0\tOffset:1\tk\t${JSON.stringify(canonical('b'))}`),
      parseDlqLine(`Partition:1\tOffset:0\tk\t${JSON.stringify(canonical('c'))}`),
    ];
    const windows = commitWindows(rows, new Set(['0:0', '1:0']));
    assert.deepEqual(windows.get(0), { lastOffset: 0, count: 1 });
    assert.deepEqual(windows.get(1), { lastOffset: 0, count: 1 });
  });

  it('allows committed offsets for explicitly discarded legacy records only', () => {
    const counters = {
      read: 2, canonical: 0, legacy: 2, duplicateIds: 0, replayable: 0,
      replayed: 0, duplicate: 0, skipped: 2, parked: 0, committed: 2,
    };
    assert.equal(reconcile(counters, { dryRun: false }).ok, false);
    assert.equal(reconcile(counters, { dryRun: false, discardLegacy: true }).ok, true);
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
