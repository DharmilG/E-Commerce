import { parse } from 'csv-parse/sync';
import { BadRequestException } from '@nestjs/common';
import type { importRowValueSchema } from '@ecom/contracts';
import type { z } from 'zod';

type Scalar = z.infer<typeof importRowValueSchema>;

export interface ParsedRow {
  rowNumber: number;
  payload: Record<string, Scalar>;
  error: { field: string; message: string } | null;
}

/**
 * Parsing and per-row validation are pure so the upload handler stays small
 * and tests can prove a bad row is isolated without a database or SQS.
 */
export function parseUpload(
  body: Buffer,
  source: 'csv' | 'json',
): ParsedRow[] {
  let raw: Record<string, unknown>[];
  try {
    if (source === 'csv') {
      raw = parse(body.toString('utf8'), {
        columns: true,
        skip_empty_lines: true,
        bom: true,
        relax_column_count: true,
      }) as Record<string, unknown>[];
    } else {
      const decoded = JSON.parse(body.toString('utf8')) as unknown;
      if (!Array.isArray(decoded)) throw new Error('JSON must be an array of rows');
      raw = decoded as Record<string, unknown>[];
    }
  } catch (error) {
    throw new BadRequestException(
      `Could not parse ${source} upload: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const seenSkus = new Set<string>();
  return raw.map((record, index) => {
    const payload: Record<string, Scalar> = {};
    for (const [key, value] of Object.entries(record)) {
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null
      ) {
        payload[key] = value;
      }
    }

    const row = { rowNumber: index + 1, payload, error: null as ParsedRow['error'] };
    for (const field of ['sku', 'name', 'price']) {
      if (payload[field] === undefined || payload[field] === '') {
        return { ...row, error: { field, message: `${field} is required` } };
      }
    }
    const sku = String(payload.sku);
    if (seenSkus.has(sku)) {
      return { ...row, error: { field: 'sku', message: 'duplicate-sku' } };
    }
    seenSkus.add(sku);
    return row;
  });
}
