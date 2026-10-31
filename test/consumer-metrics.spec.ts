import { describe, expect, it } from 'vitest';
import {
  buildConsumerStats,
  ConsumerMetrics,
  recordEventOutcome,
} from '../src/events/consumer-metrics.js';

/**
 * The counter set is owned by `@ecom/messaging` now, so this is the shape every
 * service reports: the three success counters of the three services, plus the
 * three the transport itself keeps.
 */
const ZERO = {
  accepted: 0,
  skipped: 0,
  committed: 0,
  duplicate: 0,
  ignored: 0,
  invalid: 0,
  dlq: 0,
  commit: 0,
  stalled: 0,
};

describe('ConsumerMetrics', () => {
  it('starts at zero and counts each outcome independently', () => {
    const metrics = new ConsumerMetrics();
    expect(metrics.snapshot()).toEqual(ZERO);

    metrics.record('accepted');
    metrics.record('accepted');
    metrics.record('dlq');

    expect(metrics.snapshot()).toEqual({
      ...ZERO,
      accepted: 2,
      dlq: 1,
    });
  });

  it('hands out a copy so a reader cannot mutate the counters', () => {
    const metrics = new ConsumerMetrics();
    metrics.record('ignored');

    const snapshot = metrics.snapshot();
    snapshot.ignored = 99;

    expect(metrics.snapshot().ignored).toBe(1);
  });

  it('resets every counter', () => {
    const metrics = new ConsumerMetrics();
    metrics.record('accepted');
    metrics.record('invalid');

    metrics.reset();

    expect(metrics.snapshot()).toEqual(ZERO);
  });
});

describe('recordEventOutcome', () => {
  it('folds an indexed outcome into accepted or skipped', () => {
    const metrics = new ConsumerMetrics();

    recordEventOutcome(metrics, {
      kind: 'indexed',
      status: 'accepted',
      eventId: 'e1',
    });
    recordEventOutcome(metrics, {
      kind: 'indexed',
      status: 'skipped',
      eventId: 'e2',
    });

    expect(metrics.snapshot()).toMatchObject({ accepted: 1, skipped: 1 });
  });

  it('counts a duplicate, an ignored, and an invalid event', () => {
    const metrics = new ConsumerMetrics();

    recordEventOutcome(metrics, { kind: 'duplicate', eventId: 'e1' });
    recordEventOutcome(metrics, {
      kind: 'ignored',
      reason: 'not-subscribed',
      type: 'cms.updated',
    });
    recordEventOutcome(metrics, {
      kind: 'invalid',
      stage: 'payload',
      topic: 'product.updated',
      error: 'price: required',
    });

    // `dlq` stays at zero: it counts successful DLQ writes, not verdicts.
    expect(metrics.snapshot()).toMatchObject({
      duplicate: 1,
      ignored: 1,
      invalid: 1,
      dlq: 0,
    });
  });
});

describe('buildConsumerStats', () => {
  it('reports an empty, unsampled position before the first lag sample', () => {
    const metrics = new ConsumerMetrics();

    expect(buildConsumerStats(metrics, null)).toEqual({
      ...ZERO,
      lag: {},
      totalLag: 0,
      lastCommit: null,
      sampledAt: null,
    });
  });

  it('puts the lag next to the last committed offset', () => {
    const metrics = new ConsumerMetrics();
    metrics.record('accepted');
    metrics.recordCommit('product.updated', 0, '43');

    const stats = buildConsumerStats(metrics, {
      lag: { 'product.updated': 3, 'blog.updated': 0 },
      totalLag: 3,
      sampledAt: '2026-10-31T12:00:00.000Z',
    });

    expect(stats.accepted).toBe(1);
    expect(stats.commit).toBe(1);
    // "Behind by three" and "stopped at offset 43" are different answers, and
    // the endpoint has to give both.
    expect(stats.totalLag).toBe(3);
    expect(stats.lastCommit).toMatchObject({
      topic: 'product.updated',
      partition: 0,
      offset: '43',
    });
    expect(stats.sampledAt).toBe('2026-10-31T12:00:00.000Z');
  });
});
