import { describe, expect, it, vi } from 'vitest';
import type { SearchDocumentType } from '@ecom/contracts';
import type { SearchSortOption } from '../src/search/cursor.codec.js';
import { SearchRepository } from '../src/search/search.repository.js';
import type { ValidatedSearchQuery } from '../src/search/search.types.js';

/**
 * The cursor is a keyset predicate: with a composite primary key, `id` alone is
 * not a total order. These cases inspect the generated SQL rather than a live
 * database, so the ordering rule is checked even when no Postgres is running.
 */
const capture = async (sort: SearchSortOption, type: SearchDocumentType) => {
  const query = vi.fn().mockResolvedValue({ rows: [] });
  const repository = new SearchRepository({ query } as never);

  const sortFields: Partial<ValidatedSearchQuery['cursor']> =
    sort === 'relevance'
      ? { rank: 0.5, popularity: 5 }
      : sort === 'popular'
        ? { popularity: 5 }
        : sort === 'newest'
          ? { updatedAt: '2026-01-01T00:00:00.000Z' }
          : { price: 10 };

  const validated: ValidatedSearchQuery = {
    q: 'shoe',
    rawQ: 'shoe',
    sort,
    limit: 2,
    fingerprint: 'fp',
    cursor: {
      v: 2,
      q: 'fp',
      sort,
      type,
      id: 'shared-id',
      total: 10,
      ...sortFields,
    } as ValidatedSearchQuery['cursor'],
  };

  await repository.search(validated);
  const [sql, params] = query.mock.calls[0] as [string, unknown[]];
  return { sql, params };
};

describe('search cursor keyset predicate', () => {
  it.each(['relevance', 'popular', 'newest', 'price.desc'] as const)(
    'orders %s by document_type before id and uses it as the first tie-breaker',
    async (sort) => {
      const { sql, params } = await capture(sort, 'product');

      expect(sql).toContain('document_type DESC, id DESC');
      expect(sql).toMatch(/document_type < \$\d+/);
      expect(sql).toContain('document_type = $');
      expect(sql).toContain('AND id < $');
      expect(params).toContain('product');
      expect(params).toContain('shared-id');
    },
  );

  it('uses ascending identity order for price.asc', async () => {
    const { sql, params } = await capture('price.asc', 'category');

    expect(sql).toContain('document_type ASC, id ASC');
    expect(sql).toMatch(/document_type > \$\d+/);
    expect(sql).toContain('AND id > $');
    expect(params).toContain('category');
  });

  it('does not fall back to a bare id tie-breaker', async () => {
    const { sql } = await capture('popular', 'product');

    // The old predicate ended with `popularity = $p AND id < $id`. A product
    // and a category sharing an id would then repeat or skip rows.
    expect(sql).not.toMatch(/popularity = \$\d+ AND id </);
    expect(sql).toMatch(/popularity = \$\d+ AND \(document_type/);
  });
});
