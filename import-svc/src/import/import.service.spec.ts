import { describe, expect, it, vi } from 'vitest';
import { getPool } from '../db/pool.js';
import { ImportService } from './import.service.js';
import type { ImportTaskPublisher } from './import-task-publisher.js';

vi.mock('../db/pool.js', () => ({ getPool: vi.fn() }));

const csv = 'sku,name,price\nSKU-1,A,10\nSKU-2,B,20\nSKU-1,C,30\n';

const setup = () => {
  const query = vi.fn(async (sql: string, _params?: unknown[]) => {
    if (sql.includes('SELECT count(*)')) return { rows: [{ total: 1 }] };
    if (sql.includes('SELECT * FROM import.import_jobs')) {
      return { rows: [{ id: 'job-1', status: 'pending' }] };
    }
    if (sql.includes('SELECT * FROM import.import_rows')) {
      return { rows: [{ row_number: 1 }] };
    }
    return { rows: [] };
  });
  const release = vi.fn();
  vi.mocked(getPool).mockReturnValue({
    query,
    connect: vi.fn(async () => ({ query, release })),
  } as never);

  const enqueueRow = vi.fn(async () => undefined);
  const reportFailure = vi.fn();
  const tasks = { enqueueRow, reportFailure } as unknown as ImportTaskPublisher;
  return { service: new ImportService(tasks), query, enqueueRow, reportFailure, release };
};

describe('ImportService.upload', () => {
  it('persists a job and one row per source row, then enqueues only valid rows', async () => {
    const s = setup();
    const result = await s.service.upload(Buffer.from(csv), 'csv', 'replace');

    expect(result.jobId).toMatch(/^[0-9a-f-]{36}$/);
    const jobInsert = s.query.mock.calls.find((call) =>
      call[0].includes('INSERT INTO import.import_jobs'),
    );
    expect(jobInsert?.[1]).toMatchObject([result.jobId, 'csv', 3, 1]);

    const rowInserts = s.query.mock.calls.filter((call) =>
      call[0].includes('INSERT INTO import.import_rows'),
    );
    expect(rowInserts).toHaveLength(3);
    expect(s.enqueueRow).toHaveBeenCalledTimes(2);
    expect(s.enqueueRow).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: result.jobId,
        rowNumber: 1,
        source: 'csv',
        stockMode: 'replace',
      }),
    );
  });

  it('marks a row failed when SQS refuses it without failing the batch', async () => {
    const s = setup();
    s.enqueueRow.mockRejectedValueOnce(new Error('sqs down'));
    await expect(s.service.upload(Buffer.from(csv), 'csv', 'replace')).resolves.toHaveProperty('jobId');

    expect(s.reportFailure).toHaveBeenCalledTimes(1);
    expect(s.query).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'failed'"),
      expect.arrayContaining([expect.stringContaining('sqs down')]),
    );
  });

  it('releases the client after a successful upload', async () => {
    const s = setup();
    await s.service.upload(Buffer.from(csv), 'csv', 'replace');
    expect(s.release).toHaveBeenCalled();
  });
});

describe('ImportService reads', () => {
  it('lists jobs with pagination', async () => {
    const s = setup();
    const page = await s.service.list(2, 'failed');
    expect(page).toMatchObject({ page: 2, perPage: 24, total: 1 });
  });

  it('returns null for an unknown job', async () => {
    const s = setup();
    s.query.mockImplementationOnce(async () => ({ rows: [] }));
    expect(await s.service.find('missing')).toBeNull();
  });
});
