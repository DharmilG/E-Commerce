import { describe, expect, it, vi } from 'vitest';
import type { ProcessImportRowJob } from '@ecom/contracts';
import { getPool } from '../db/pool.js';
import type { ImportOutbox } from '../outbox/import-outbox.js';
import { ImportRowHandler } from './import-row.handler.js';

vi.mock('../db/pool.js', () => ({ getPool: vi.fn() }));

const job: ProcessImportRowJob = {
  jobId: 'job-1',
  rowNumber: 1,
  source: 'csv',
  stockMode: 'replace',
  row: { sku: 'SKU-1', name: 'Widget', price: '10' },
};

const setup = (status = 'pending') => {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('SELECT status FROM import.import_rows')) {
      return { rows: [{ status }] };
    }
    return { rows: [] };
  });
  const release = vi.fn();
  vi.mocked(getPool).mockReturnValue({
    query,
    connect: vi.fn(async () => ({ query, release })),
  } as never);
  const record = vi.fn(async () => 'event-1');
  return { handler: new ImportRowHandler({ record } as unknown as ImportOutbox), query, record, release };
};

describe('ImportRowHandler', () => {
  it('writes the outbox event and marks the row processed in one transaction', async () => {
    const s = setup();
    await s.handler.handle(job);

    const sqls = s.query.mock.calls.map((call) => call[0] as string);
    expect(sqls).toContain('BEGIN');
    expect(sqls).toContain('COMMIT');
    expect(sqls.some((sql) => sql.includes("status = 'processed'"))).toBe(true);
    expect(sqls.some((sql) => sql.includes('success_count = success_count + 1'))).toBe(true);
    expect(s.record).toHaveBeenCalledWith(
      expect.objectContaining({ query: s.query }),
      expect.objectContaining({ sku: 'SKU-1' }),
      expect.any(Date),
    );
    expect(s.release).toHaveBeenCalled();
  });

  it('does nothing for a row already processed by a redelivery', async () => {
    const s = setup('processed');
    await s.handler.handle(job);
    expect(s.record).not.toHaveBeenCalled();
    expect(s.query.mock.calls.map((c) => c[0])).toContain('ROLLBACK');
  });

  it('marks an unfixable row failed and acknowledges it', async () => {
    const s = setup();
    await expect(s.handler.handle({ ...job, row: { name: 'No SKU', price: 1 } })).resolves.toBeUndefined();
    expect(s.record).not.toHaveBeenCalled();
    expect(s.query).toHaveBeenCalledWith(
      expect.stringContaining("status = 'failed'"),
      [job.jobId, job.rowNumber, expect.stringContaining('sku')],
    );
  });

  it('throws a transient outbox failure so SQS can redrive', async () => {
    const s = setup();
    s.record.mockRejectedValueOnce(new Error('db down'));
    await expect(s.handler.handle(job)).rejects.toThrow('db down');
    expect(s.query.mock.calls.map((c) => c[0])).toContain('ROLLBACK');
  });
});
