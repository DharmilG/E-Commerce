import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BACKFILL_OUTBOX_ENVELOPES_SQL } from './backfill-outbox-envelopes.js';

const sql = BACKFILL_OUTBOX_ENVELOPES_SQL;

describe('import outbox envelope backfill declaration', () => {
  it('matches the migration file exactly', () => {
    const file = readFileSync(
      new URL('../../db/003-backfill-outbox-envelopes.sql', import.meta.url),
      'utf8',
    );
    expect(file).toBe(sql);
  });

  it('rewrites only pending rows and leaves delivery history alone', () => {
    expect(sql).toContain("WHERE status = 'pending'");
    expect(sql).toContain("UPDATE import.outbox");
  });

  it('drops both 1.x aliases and pins the three canonical fields', () => {
    expect(sql).toContain("envelope ? 'topic'");
    expect(sql).toContain("envelope ? 'eventType'");
    expect(sql).toContain("'type',           COALESCE(");
    expect(sql).toContain("'version',        CASE");
    expect(sql).toContain("'idempotencyKey', COALESCE(");
    expect(sql).toContain("'1'::jsonb");
    expect(sql).toContain('event_id::text');
    expect(sql).toContain('event_type');
  });

  it('matches only 1.x-shaped envelopes so a re-run is a no-op', () => {
    expect(sql).toContain("jsonb_typeof(envelope->'version') IS DISTINCT FROM 'number'");
    expect(sql).toContain("COALESCE(envelope->>'idempotencyKey', '') = ''");
    expect(sql).toContain("COALESCE(envelope->>'type', '') = ''");
  });
});
