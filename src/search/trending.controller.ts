import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ServiceKeyGuard } from '../auth/guards/service-key.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { SearchService } from './search.service.js';
import {
  trendingQuerySchema,
  type TrendingQuery,
  type TrendingResponse,
} from './trending.types.js';

/**
 * Read-only trending/curated source for the palette. It lives on the same
 * internal prefix and service key as the other `search/internal` routes: the
 * storefront calls it from its own BFF, so the key never reaches the browser.
 */
@Controller('search/internal')
@UseGuards(ServiceKeyGuard)
export class TrendingController {
  constructor(private readonly searchService: SearchService) {}

  @Get('trending')
  @Header('Cache-Control', 'no-store')
  trending(
    @Query(new ZodValidationPipe(trendingQuerySchema)) query: TrendingQuery,
  ): Promise<TrendingResponse> {
    return this.searchService.trending(query.limit);
  }
}
