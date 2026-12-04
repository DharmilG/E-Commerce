import { searchResultItemSchema } from '@ecom/contracts';
import { z } from 'zod';

// One place owns the bounds: the pipe validates against them and the service
// falls back to the same default when called outside HTTP.
export const DEFAULT_TRENDING_LIMIT = 8;
export const MAX_TRENDING_LIMIT = 20;

export const trendingQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_TRENDING_LIMIT)
      .default(DEFAULT_TRENDING_LIMIT),
  })
  .strict();

export type TrendingQuery = z.infer<typeof trendingQuerySchema>;

// `items` reuses the public search item shape so a palette client can render
// curated cards with the same mapper it already uses for suggest/search.
// `terms` is the string[] projection the trending-terms port consumes.
export const trendingResponseSchema = z
  .object({
    terms: z.array(z.string()),
    items: z.array(searchResultItemSchema),
    generatedAt: z.string(),
  })
  .strict();

export type TrendingResponse = z.infer<typeof trendingResponseSchema>;
