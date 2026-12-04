import { describe, expect, it } from 'vitest';
import { parseUpload } from './parse-upload.js';

describe('parseUpload', () => {
  it('parses CSV rows with a header', () => {
    const csv = 'sku,name,price\nSKU-1,Widget,10\nSKU-2,Gadget,20\n';
    const rows = parseUpload(Buffer.from(csv), 'csv');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      rowNumber: 1,
      payload: { sku: 'SKU-1', name: 'Widget', price: '10' },
      error: null,
    });
    expect(rows[1]?.rowNumber).toBe(2);
  });

  it('parses a JSON array of rows', () => {
    const rows = parseUpload(
      Buffer.from(JSON.stringify([{ sku: 'J-1', name: 'Thing', price: 5 }])),
      'json',
    );
    expect(rows[0]?.payload.price).toBe(5);
    expect(rows[0]?.error).toBeNull();
  });

  it('isolates a malformed row instead of failing the file', () => {
    const csv = 'sku,name,price\n,Widget,10\nSKU-2,Gadget,20\n';
    const rows = parseUpload(Buffer.from(csv), 'csv');
    expect(rows[0]?.error).toEqual({ field: 'sku', message: 'sku is required' });
    expect(rows[1]?.error).toBeNull();
  });

  it('flags a duplicate SKU as a failed row', () => {
    const csv = 'sku,name,price\nSKU-1,A,10\nSKU-1,B,20\n';
    const rows = parseUpload(Buffer.from(csv), 'csv');
    expect(rows[0]?.error).toBeNull();
    expect(rows[1]?.error).toEqual({ field: 'sku', message: 'duplicate-sku' });
  });

  it('rejects a whole file that cannot be parsed', () => {
    expect(() => parseUpload(Buffer.from('not json'), 'json')).toThrow();
  });
});
