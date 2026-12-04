import { Injectable, Logger } from '@nestjs/common';
import type { ProcessImportRowJob } from '@ecom/contracts';
import { getPool } from '../db/pool.js';
import { ImportOutbox } from '../outbox/import-outbox.js';
import { rowToEvent } from './row-to-event.js';

/**
 * Resolves and writes one row. A deterministic bad row is marked failed and
 * acknowledged; a transient error throws so SQS redrives and, after five
 * attempts, dead-letters it.
 */
@Injectable()
export class ImportRowHandler {
  private readonly logger = new Logger(ImportRowHandler.name);

  constructor(private readonly outbox: ImportOutbox) {}

  async handle(job: ProcessImportRowJob): Promise<void> {
    let payload;
    try {
      payload = rowToEvent(job.row);
    } catch (error) {
      this.logger.warn(
        `Row ${job.rowNumber} of ${job.jobId} cannot become an event: ${describe(error)}`,
      );
      await this.fail(job, error);
      return;
    }

    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const current = await client.query<{ status: string }>(
        `SELECT status FROM import.import_rows
          WHERE job_id = $1 AND row_number = $2 FOR UPDATE`,
        [job.jobId, job.rowNumber],
      );
      if (current.rows[0]?.status === 'processed') {
        await client.query('ROLLBACK');
        return;
      }

      await this.outbox.record(client, payload, new Date(payload.updatedAt));
      await client.query(
        `UPDATE import.import_rows
            SET status = 'processed', product_id = $3, updated_at = now()
          WHERE job_id = $1 AND row_number = $2`,
        [job.jobId, job.rowNumber, payload.productId],
      );
      await client.query(
        `UPDATE import.import_jobs
            SET success_count = success_count + 1, updated_at = now()
          WHERE id = $1`,
        [job.jobId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async fail(job: ProcessImportRowJob, error: unknown): Promise<void> {
    await getPool().query(
      `UPDATE import.import_rows
          SET status = 'failed', error = $3::jsonb, updated_at = now()
        WHERE job_id = $1 AND row_number = $2`,
      [
        job.jobId,
        job.rowNumber,
        JSON.stringify([{ field: 'row', message: describe(error) }]),
      ],
    );
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
