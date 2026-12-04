import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IMPORT_OUTBOX_SQL } from './outbox-schema.js';

describe('import outbox declaration', () => {
  it('matches the migration file exactly', () => {
    const file = readFileSync(
      new URL('../../db/002-import-outbox.sql', import.meta.url),
      'utf8',
    );
    expect(file).toBe(IMPORT_OUTBOX_SQL);
  });

  it('pins the event and the identity invariant', () => {
    expect(IMPORT_OUTBOX_SQL).toContain("event_type = 'product.imported'");
    expect(IMPORT_OUTBOX_SQL).toContain("envelope->'payload'->>'productId' = aggregate_id::text");
    expect(IMPORT_OUTBOX_SQL).toContain("status = 'pending'");
  });
});
