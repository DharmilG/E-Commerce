import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { KafkaLagSampler } from '@ecom/messaging';
import { ServiceKeyGuard } from '../auth/guards/service-key.guard.js';
import {
  buildConsumerStats,
  ConsumerMetrics,
  type ConsumerStatsSnapshot,
} from './consumer-metrics.js';

/** Operational view of the one consumer group; never a shopper route. */
@Controller('cart/internal')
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
