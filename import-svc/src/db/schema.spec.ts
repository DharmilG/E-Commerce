import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IMPORT_SCHEMA_SQL, IMPORT_TABLES } from './schema.js';

describe('import schema declaration', () => {
  it('matches the migration file exactly', () => {
    const file = readFileSync(
      new URL('../../db/001-import-schema.sql', import.meta.url),
      'utf8',
    );
    expect(file).toBe(IMPORT_SCHEMA_SQL);
  });

  it('declares exactly the two owned tables', () => {
    expect(IMPORT_TABLES.map((t) => t.name)).toEqual([
      'import_jobs',
      'import_rows',
    ]);
  });

  it('keeps the batch report columns', () => {
    const jobs = IMPORT_TABLES.find((t) => t.name === 'import_jobs');
    expect(jobs?.columns).toEqual([
      'id', 'source', 'file_key', 'status', 'total_rows', 'success_count',
      'failed_count', 'errors', 'created_by', 'created_at', 'updated_at',
    ]);
  });

  it('keys each row by job and row number so a retry updates one row', () => {
    const rows = IMPORT_TABLES.find((t) => t.name === 'import_rows');
    expect(rows?.columns).toEqual([
      'id', 'job_id', 'row_number', 'status', 'payload', 'error',
      'product_id', 'created_at', 'updated_at',
    ]);
    expect(IMPORT_SCHEMA_SQL).toContain('UNIQUE INDEX');
    expect(IMPORT_SCHEMA_SQL).toContain('(job_id, row_number)');
  });
});
