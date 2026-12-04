import { randomUUID } from 'node:crypto';
import {
  productImportedPayloadSchema,
  type ProductImportedPayload,
} from '@ecom/contracts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string {
  return typeof value === 'string'
    ? value
    : typeof value === 'number'
      ? String(value)
      : '';
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 200);
}

/**
 * Turns one uploaded row into the full contract payload. A missing id is
 * minted here so a CSV need not carry one; everything else comes from the row
 * with a documented default. The schema is the final authority - parse throws
 * for a row that cannot become an event.
 */
export function rowToEvent(row: Record<string, unknown>): ProductImportedPayload {
  const id = typeof row.id === 'string' && UUID.test(row.id) ? row.id : randomUUID();
  const name = text(row.name);
  const slug = typeof row.slug === 'string' && row.slug ? row.slug : slugify(name);
  const stock =
    typeof row.stock === 'number' && Number.isInteger(row.stock) && row.stock >= 0
      ? row.stock
      : undefined;

  return productImportedPayloadSchema.parse({
    productId: id,
    sku: text(row.sku),
    name,
    slug,
    description: typeof row.description === 'string' ? row.description : undefined,
    categorySlug: typeof row.categorySlug === 'string' ? row.categorySlug : undefined,
    brandName: typeof row.brandName === 'string' ? row.brandName : undefined,
    price:
      typeof row.price === 'number' ||
      (typeof row.price === 'string' && row.price.trim().length > 0)
        ? (row.price as string | number)
        : '',
    stock,
    status: row.status === 'inactive' ? 'inactive' : 'active',
    updatedAt: new Date().toISOString(),
  } satisfies ProductImportedPayload);
}
