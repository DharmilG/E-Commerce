import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { KafkaLagSampler } from '@ecom/messaging';
import { ServiceKeyGuard } from '../auth/guards/service-key.guard.js';
import {
  buildConsumerStats,
  ConsumerMetrics,
  type ConsumerStatsSnapshot,
} from './consumer-metrics.js';

/**
 * Observability for the event pipeline: the counters are the only way to see
 * how many records were ignored, deduped, or dead-lettered without reading
 * logs. Same `search/internal` prefix and service key as the indexer routes.
 *
 * Additive in `srch-002`: the counters are unchanged and `lag`, `totalLag`,
 * `lastCommit` and `sampledAt` are new, so a dashboard written against the old
 * payload keeps working.
 */
@Controller('search/internal')
@UseGuards(ServiceKeyGuard)
export class ConsumerStatsController {
  constructor(
    private readonly metrics: ConsumerMetrics,
    private readonly lag: KafkaLagSampler,
  ) {}

  @Get('consumer-stats')
  @Header('Cache-Control', 'no-store')
  snapshot(): ConsumerStatsSnapshot {
    return buildConsumerStats(this.metrics, this.lag.latest());
  }
}
