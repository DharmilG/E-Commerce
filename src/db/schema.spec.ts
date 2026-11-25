import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NOTIFY_SCHEMA_SQL, NOTIFY_TABLES } from './schema.js';

describe('notify schema declaration', () => {
  it('matches the migration file exactly', () => {
    const file = readFileSync(
      new URL('../../db/001-notify-schema.sql', import.meta.url),
      'utf8',
    );
    expect(file).toBe(NOTIFY_SCHEMA_SQL);
  });

  it('declares exactly the two owned tables', () => {
    expect(NOTIFY_TABLES.map((t) => t.name)).toEqual([
      'email_logs',
      'processed_events',
    ]);
  });

  it('keeps the audit columns and the dedupe key', () => {
    const emailLogs = NOTIFY_TABLES.find((t) => t.name === 'email_logs');
    expect(emailLogs?.columns).toEqual([
      'id',
      'user_id',
      'aggregate_id',
      'to_address',
      'subject',
      'template',
      'idempotency_key',
      'status',
      'attempts',
      'last_error',
      'provider_message_id',
      'created_at',
      'sent_at',
    ]);
    expect(NOTIFY_TABLES.find((t) => t.name === 'processed_events')?.columns).toEqual([
      'event_id',
      'topic',
      'processed_at',
    ]);
  });

  it('does not create the dropped reminder.dispatch queue', () => {
    expect(NOTIFY_SCHEMA_SQL).not.toContain('reminder.dispatch');
  });
});
