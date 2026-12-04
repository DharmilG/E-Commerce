import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { ServiceKeyGuard } from '../auth/guards/service-key.guard.js';
import { CatalogMetrics } from './catalog-metrics.js';

/** Operational view of the catalog dependency; no shopper data or credentials. */
@Controller('cart/internal')
@UseGuards(ServiceKeyGuard)
export class CatalogMetricsController {
  constructor(private readonly metrics: CatalogMetrics) {}

  @Get('catalog-metrics')
  @Header('Cache-Control', 'no-store')
  snapshot(): { catalogUnavailable: number } {
    return this.metrics.snapshot();
  }
}
