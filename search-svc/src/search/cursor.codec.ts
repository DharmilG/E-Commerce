import { createHash } from 'node:crypto';
import type { SearchDocumentType } from '@ecom/contracts';

export type SearchSortOption =
  | 'relevance'
  | 'price.asc'
  | 'price.desc'
  | 'newest'
  | 'popular';

export interface CanonicalQueryParams {
  q: string;
  type?: 'product' | 'category' | 'blog';
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  sort: SearchSortOption;
}

export interface CursorPayload {
  // v2 adds `type`: the primary key is (document_type, id), so an id alone is
  // not a total order when a product and a category share one.
  v: 2;
  q: string; // sha256 query and filter fingerprint
  sort: SearchSortOption;
  type: SearchDocumentType; // first tie-breaker after the sort fields
  id: string; // second tie-breaker
  rank?: number;
  popularity?: number;
  updatedAt?: string; // ISO string
  price?: number;
  total?: number;
}

export class CursorValidationError extends Error {
  constructor(
    public readonly code: 'CURSOR_INVALID',
    message: string,
  ) {
    super(message);
    this.name = 'CursorValidationError';
  }
}

export function computeQueryFingerprint(params: CanonicalQueryParams): string {
  const parts = [
    params.q.trim().toLowerCase(),
    params.type ?? '',
    params.category ?? '',
    params.minPrice !== undefined ? String(params.minPrice) : '',
    params.maxPrice !== undefined ? String(params.maxPrice) : '',
    params.sort,
  ];
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

export function encodeCursor(payload: CursorPayload): string {
  const json = JSON.stringify(payload);
  return Buffer.from(json, 'utf8').toString('base64url');
}

export function decodeCursor(
  raw: string,
  expectedFingerprint: string,
): CursorPayload {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new CursorValidationError('CURSOR_INVALID', 'Cursor must be a non-empty string');
  }

  let jsonStr: string;
  try {
    const buf = Buffer.from(raw, 'base64url');
    if (buf.length === 0) {
      throw new Error('Empty decoded buffer');
    }
    jsonStr = buf.toString('utf8');
  } catch {
    throw new CursorValidationError('CURSOR_INVALID', 'Invalid base64url cursor format');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new CursorValidationError('CURSOR_INVALID', 'Malformed cursor JSON envelope');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new CursorValidationError('CURSOR_INVALID', 'Cursor payload must be an object');
  }

  const p = parsed as Record<string, unknown>;

  // v1 carried only `id`; decoding one would silently skip or repeat rows at
  // equal sort keys. Reject it so the client restarts pagination visibly.
  if (p.v !== 2) {
    throw new CursorValidationError('CURSOR_INVALID', 'Unsupported cursor version');
  }

  if (p.type !== 'product' && p.type !== 'category' && p.type !== 'blog') {
    throw new CursorValidationError('CURSOR_INVALID', 'Cursor missing a valid document type');
  }

  if (typeof p.id !== 'string' || p.id.trim().length === 0) {
    throw new CursorValidationError('CURSOR_INVALID', 'Cursor missing valid document id');
  }

  if (typeof p.q !== 'string' || p.q !== expectedFingerprint) {
    throw new CursorValidationError(
      'CURSOR_INVALID',
      'Cursor does not match active search query or filter parameters',
    );
  }

  const validSorts: SearchSortOption[] = [
    'relevance',
    'price.asc',
    'price.desc',
    'newest',
    'popular',
  ];
  if (typeof p.sort !== 'string' || !validSorts.includes(p.sort as SearchSortOption)) {
    throw new CursorValidationError('CURSOR_INVALID', 'Cursor carries invalid sort option');
  }

  const sort = p.sort as SearchSortOption;

  if (sort === 'relevance') {
    if (typeof p.rank !== 'number' || Number.isNaN(p.rank)) {
      throw new CursorValidationError('CURSOR_INVALID', 'Relevance cursor missing rank score');
    }
    if (typeof p.popularity !== 'number' || Number.isNaN(p.popularity)) {
      throw new CursorValidationError('CURSOR_INVALID', 'Relevance cursor missing popularity score');
    }
  } else if (sort === 'popular') {
    if (typeof p.popularity !== 'number' || Number.isNaN(p.popularity)) {
      throw new CursorValidationError('CURSOR_INVALID', 'Popular cursor missing popularity score');
    }
  } else if (sort === 'newest') {
    if (typeof p.updatedAt !== 'string' || Number.isNaN(Date.parse(p.updatedAt))) {
      throw new CursorValidationError('CURSOR_INVALID', 'Newest cursor missing valid updatedAt timestamp');
    }
  } else if (sort === 'price.asc' || sort === 'price.desc') {
    if (typeof p.price !== 'number' || Number.isNaN(p.price)) {
      throw new CursorValidationError('CURSOR_INVALID', 'Price cursor missing valid price value');
    }
  }

  if (p.total !== undefined && (typeof p.total !== 'number' || p.total < 0)) {
    throw new CursorValidationError('CURSOR_INVALID', 'Cursor carries invalid totalHits value');
  }

  return p as unknown as CursorPayload;
}
