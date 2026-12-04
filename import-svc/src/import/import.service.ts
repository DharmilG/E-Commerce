import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ProcessImportRowJob } from '@ecom/contracts';
import { getPool } from '../db/pool.js';
import { ImportTaskPublisher } from './import-task-publisher.js';
import { parseUpload } from './parse-upload.js';

export interface UploadResult {
  jobId: string;
}

@Injectable()
export class ImportService {
  constructor(private readonly tasks: ImportTaskPublisher) {}

  async upload(
    body: Buffer,
    source: 'csv' | 'json',
    stockMode: 'replace' | 'add',
  ): Promise<UploadResult> {
    const rows = parseUpload(body, source);
    const jobId = randomUUID();
    const invalid = rows.filter((r) => r.error).length;
    const client = await getPool().connect();

    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO import.import_jobs (id, source, total_rows, failed_count)
         VALUES ($1, $2, $3, $4)`,
        [jobId, source, rows.length, invalid],
      );
      for (const row of rows) {
        await client.query(
          `INSERT INTO import.import_rows
             (id, job_id, row_number, status, payload, error)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            randomUUID(),
            jobId,
            row.rowNumber,
            row.error ? 'failed' : 'pending',
            JSON.stringify(row.payload),
            row.error ? JSON.stringify([row.error]) : null,
          ],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    for (const row of rows) {
      if (row.error) continue;
      const job: ProcessImportRowJob = {
        jobId,
        rowNumber: row.rowNumber,
        source,
        stockMode,
        row: row.payload,
      };
      try {
        await this.tasks.enqueueRow(job);
      } catch (error) {
        this.tasks.reportFailure(job, error);
        await this.markRowFailed(jobId, row.rowNumber, error);
      }
    }

    return { jobId };
  }

  private async markRowFailed(
    jobId: string,
    rowNumber: number,
    error: unknown,
  ): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    await getPool().query(
      `UPDATE import.import_rows
          SET status = 'failed', error = $3::jsonb, updated_at = now()
        WHERE job_id = $1 AND row_number = $2`,
      [jobId, rowNumber, JSON.stringify([{ field: 'enqueue', message }])],
    );
    await getPool().query(
      `UPDATE import.import_jobs
          SET failed_count = failed_count + 1, updated_at = now()
        WHERE id = $1`,
      [jobId],
    );
  }

  async list(page: number, status?: string): Promise<unknown> {
    const perPage = 24;
    const where = status ? 'WHERE status = $3' : '';
    const params: unknown[] = [perPage, (page - 1) * perPage];
    if (status) params.push(status);
    const pool = getPool();
    const [rows, count] = await Promise.all([
      pool.query(
        `SELECT * FROM import.import_jobs ${where}
          ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
        params,
      ),
      pool.query(`SELECT count(*)::int AS total FROM import.import_jobs ${where}`, params.slice(2)),
    ]);
    return { data: rows.rows, page, perPage, total: count.rows[0]?.total ?? 0 };
  }

  async find(id: string): Promise<{ job: unknown; report: unknown[] } | null> {
    const pool = getPool();
    const job = await pool.query('SELECT * FROM import.import_jobs WHERE id = $1', [id]);
    if (job.rows.length === 0) return null;
    const rows = await pool.query(
      'SELECT * FROM import.import_rows WHERE job_id = $1 ORDER BY row_number',
      [id],
    );
    return { job: job.rows[0], report: rows.rows };
  }
}
