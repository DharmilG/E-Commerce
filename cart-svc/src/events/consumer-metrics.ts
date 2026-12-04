import { Injectable } from '@nestjs/common';
import {
  ConsumerMetrics as SharedConsumerMetrics,
  type ConsumerCommitMark,
  type ConsumerCounters,
  type LagSample,
} from '@ecom/messaging';

/** The shared counters, exposed as an injectable Nest provider. */
@Injectable()
export class ConsumerMetrics extends SharedConsumerMetrics {}

/** Body of GET /api/v1/cart/internal/consumer-stats. */
export interface ConsumerStatsSnapshot extends ConsumerCounters {
  lag: Record<string, number>;
  totalLag: number;
  lastCommit: ConsumerCommitMark | null;
  sampledAt: string | null;
}

/**
 * Counters and position together: a lag without a last commit cannot tell
 * "behind" from "stopped", which is the question this route exists to answer.
 * A sample that cannot be taken is simply absent, never a stalled commit.
 */
export function buildConsumerStats(
  metrics: ConsumerMetrics,
  sample: LagSample | null,
): ConsumerStatsSnapshot {
  return {
    ...metrics.snapshot(),
    lag: sample?.lag ?? {},
    totalLag: sample?.totalLag ?? 0,
    lastCommit: metrics.lastCommit(),
    sampledAt: sample?.sampledAt ?? null,
  };
}
