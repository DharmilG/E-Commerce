import { Injectable } from '@nestjs/common';
import {
  ConsumerMetrics as SharedConsumerMetrics,
  recordHandlerOutcome,
  type ConsumerCommitMark,
  type ConsumerCounters,
  type LagSample,
} from '@ecom/messaging';
import type { HandleEventOutcome } from '../indexer/indexer.service.js';
import { toHandlerOutcome } from './handler-outcome.js';

/**
 * The counters themselves live in `@ecom/messaging` now, so all three services
 * report the same names. What stays here is the Nest provider and the fold from
 * this service's own verdict type.
 *
 * Subclassing rather than aliasing keeps `ConsumerMetrics` injectable and keeps
 * every existing constructor signature unchanged.
 */
@Injectable()
export class ConsumerMetrics extends SharedConsumerMetrics {}

/**
 * What `GET /api/v1/search/internal/consumer-stats` answers.
 *
 * Counters first, then the position and the lag next to each other: a lag
 * without a last commit cannot distinguish "behind" from "stopped", which is
 * the one question this endpoint exists to answer.
 */
export interface ConsumerStatsSnapshot extends ConsumerCounters {
  /** Uncommitted records per topic, from the last background sample. */
  lag: Record<string, number>;
  totalLag: number;
  lastCommit: ConsumerCommitMark | null;
  /** `null` until the first sample; the gauge is not the consumer's health. */
  sampledAt: string | null;
}

/**
 * Folds one `handleEvent` result into the counters.
 *
 * `dlq` is deliberately *not* recorded here: it counts DLQ writes that actually
 * succeeded, and only the transport knows that.
 */
export function recordEventOutcome(
  metrics: ConsumerMetrics,
  outcome: HandleEventOutcome,
): void {
  recordHandlerOutcome(metrics, toHandlerOutcome(outcome));
}

/** Composes the endpoint's payload from the counters and the last lag sample. */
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
