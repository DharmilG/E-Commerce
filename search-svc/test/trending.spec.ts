import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodValidationPipe } from '../src/common/pipes/zod-validation.pipe.js';
import { SearchService } from '../src/search/search.service.js';
import type { SearchRepository } from '../src/search/search.repository.js';
import type { RedisService } from '../src/redis/redis.service.js';
import { TrendingController } from '../src/search/trending.controller.js';
import type { TrendingRow } from '../src/search/search.types.js';
import {
  DEFAULT_TRENDING_LIMIT,
  MAX_TRENDING_LIMIT,
  trendingQuerySchema,
  trendingResponseSchema,
} from '../src/search/trending.types.js';

const sampleRows: TrendingRow[] = [
  {
    id: 'prod-1',
    document_type: 'product',
    title: 'Velocity Road Runner',
    slug: 'velocity-road-runner',
    image_url: 'https://img.com/prod.jpg',
    price: '149.99',
    effective_price: '129.99',
    popularity: 95,
    source_updated_at: new Date('2026-11-01T10:00:00.000Z'),
  },
  {
    id: 'cat-1',
    document_type: 'category',
    title: 'Road Running',
    slug: 'road-running',
    image_url: null,
    price: null,
    effective_price: null,
    popularity: 80,
    source_updated_at: new Date('2026-11-02T11:00:00.000Z'),
  },
];

describe('trending', () => {
  let service: SearchService;
  let repository: { trending: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    repository = { trending: vi.fn().mockResolvedValue(sampleRows) };
    service = new SearchService(
      repository as unknown as SearchRepository,
      {} as RedisService,
    );
  });

  it('reads a bounded list from the repository and projects terms plus items', async () => {
    const result = await service.trending(5);

    expect(repository.trending).toHaveBeenCalledWith(5);
    expect(result.terms).toEqual(['Velocity Road Runner', 'Road Running']);
    expect(result.items).toEqual([
      {
        id: 'prod-1',
        type: 'product',
        title: 'Velocity Road Runner',
        slug: 'velocity-road-runner',
        image: 'https://img.com/prod.jpg',
        price: 149.99,
        effectivePrice: 129.99,
        popularity: 95,
        updatedAt: '2026-11-01T10:00:00.000Z',
      },
      {
        id: 'cat-1',
        type: 'category',
        title: 'Road Running',
        slug: 'road-running',
        image: undefined,
        price: null,
        effectivePrice: null,
        popularity: 80,
        updatedAt: '2026-11-02T11:00:00.000Z',
      },
    ]);
    expect(Number.isNaN(Date.parse(result.generatedAt))).toBe(false);
    expect(trendingResponseSchema.safeParse(result).success).toBe(true);
  });

  it('uses the shared default limit when none is supplied', async () => {
    await service.trending();
    expect(repository.trending).toHaveBeenCalledWith(DEFAULT_TRENDING_LIMIT);
  });

  it('returns two empty lists for an empty index instead of inventing data', async () => {
    repository.trending.mockResolvedValueOnce([]);

    const result = await service.trending(3);

    expect(result.terms).toEqual([]);
    expect(result.items).toEqual([]);
    expect(trendingResponseSchema.safeParse(result).success).toBe(true);
  });
});

describe('trending query validation', () => {
  const pipe = new ZodValidationPipe(trendingQuerySchema);

  it('defaults the limit and coerces a string from the query string', () => {
    expect(trendingQuerySchema.parse({})).toEqual({ limit: DEFAULT_TRENDING_LIMIT });
    expect(pipe.transform({ limit: '12' })).toEqual({ limit: 12 });
  });

  it('accepts both bounds of the limit range', () => {
    expect(pipe.transform({ limit: 1 })).toEqual({ limit: 1 });
    expect(pipe.transform({ limit: MAX_TRENDING_LIMIT })).toEqual({
      limit: MAX_TRENDING_LIMIT,
    });
  });

  it.each([0, -1, MAX_TRENDING_LIMIT + 1, 2.5, 'abc'])(
    'rejects out-of-range or non-integer limit %s',
    (limit) => {
      expect(() => pipe.transform({ limit })).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ code: 'VALIDATION_FAILED' }),
        }),
      );
    },
  );

  it('rejects unknown query parameters', () => {
    expect(() => pipe.transform({ extra: 'bad' })).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'VALIDATION_FAILED' }),
      }),
    );
  });
});

describe('TrendingController', () => {
  it('passes the validated limit through to the service', async () => {
    const response = {
      terms: ['Road Running'],
      items: [],
      generatedAt: '2026-11-25T00:00:00.000Z',
    };
    const trending = vi.fn().mockResolvedValue(response);
    const controller = new TrendingController({ trending } as unknown as SearchService);

    await expect(controller.trending({ limit: 4 })).resolves.toBe(response);
    expect(trending).toHaveBeenCalledWith(4);
  });
});
