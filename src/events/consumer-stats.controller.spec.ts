import type { KafkaLagSampler } from '@ecom/messaging';
import { describe, expect, it } from 'vitest';
import { ConsumerStatsController } from './consumer-stats.controller.js';
import { buildConsumerStats, ConsumerMetrics } from './consumer-metrics.js';

const counters = {
  accepted: 3,
  skipped: 1,
  committed: 3,
  duplicate: 1,
  ignored: 0,
  invalid: 1,
  dlq: 1,
  commit: 3,
  stalled: 0,
};
const commit = {
  topic: 'order.created',
  partition: 0,
  offset: '41',
  committedAt: '2026-11-25T10:00:00.000Z',
};

const setup = (sample: unknown) => {
  const metrics = {
    snapshot: () => counters,
    lastCommit: () => commit,
  } as unknown as ConsumerMetrics;
  const lag = { latest: () => sample } as unknown as KafkaLagSampler;
  return { metrics, lag, controller: new ConsumerStatsController(metrics, lag) };
};

describe('buildConsumerStats', () => {
  it('reports counters next to lag, total lag, last commit and sample time', () => {
    const s = setup({
      lag: { 'order.created': 4 },
      totalLag: 4,
      sampledAt: '2026-11-25T10:00:05.000Z',
    });
    expect(s.controller.snapshot()).toEqual({
      ...counters,
      lag: { 'order.created': 4 },
      totalLag: 4,
      lastCommit: commit,
      sampledAt: '2026-11-25T10:00:05.000Z',
    });
  });

  it('reports an empty sample without hiding the counters', () => {
    const s = setup(null);
    expect(buildConsumerStats(s.metrics, null)).toEqual({
      ...counters,
      lag: {},
      totalLag: 0,
      lastCommit: commit,
      sampledAt: null,
    });
  });
});
