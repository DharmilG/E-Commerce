import { describe, expect, it } from 'vitest';
import { rowToEvent } from './row-to-event.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('rowToEvent', () => {
  it('maps a row to the full product.imported payload', () => {
    const event = rowToEvent({
      sku: 'SKU-1',
      name: 'Linen Shirt',
      price: '19.99',
      stock: 4,
    });
    expect(event.productId).toMatch(UUID);
    expect(event).toMatchObject({
      sku: 'SKU-1',
      name: 'Linen Shirt',
      slug: 'linen-shirt',
      price: '19.99',
      stock: 4,
      status: 'active',
    });
    expect(event.updatedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it('uses a supplied valid id as the product identity', () => {
    const id = '0190a8b0-0000-7000-8000-000000000f01';
    expect(rowToEvent({ id, sku: 'S', name: 'N', price: 1 }).productId).toBe(id);
  });

  it('slugifies a name with punctuation and keeps an explicit slug', () => {
    expect(rowToEvent({ sku: 'S', name: 'Blue & Red!', price: 1 }).slug).toBe('blue-red');
    expect(rowToEvent({ sku: 'S', name: 'N', slug: 'custom-slug', price: 1 }).slug).toBe(
      'custom-slug',
    );
  });

  it('throws for a row the contract cannot accept', () => {
    expect(() => rowToEvent({ name: 'No SKU', price: 1 })).toThrow();
    expect(() => rowToEvent({ sku: 'S', name: 'N', price: '' })).toThrow();
  });
});
