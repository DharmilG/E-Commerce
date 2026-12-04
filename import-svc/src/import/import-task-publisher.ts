import { Inject, Injectable, Logger } from '@nestjs/common';
import { TASK_QUEUES, type ProcessImportRowJob } from '@ecom/contracts';
import type { TaskQueuePort } from '@ecom/messaging';
import { SQS_TASK_QUEUE } from '@ecom/messaging/nest/tasks';

@Injectable()
export class ImportTaskPublisher {
  private readonly logger = new Logger(ImportTaskPublisher.name);

  constructor(@Inject(SQS_TASK_QUEUE) private readonly tasks: TaskQueuePort) {}

  async enqueueRow(job: ProcessImportRowJob): Promise<void> {
    await this.tasks.enqueue(TASK_QUEUES.importProcessRow, {
      type: 'import.process-row',
      idempotencyKey: `import-row:${job.jobId}:${job.rowNumber}`,
      payload: job,
    });
  }

  /** A queue refusal marks only that row; the rest of the file is unaffected. */
  reportFailure(job: ProcessImportRowJob, error: unknown): void {
    this.logger.error(
      `Could not enqueue row ${job.rowNumber} of job ${job.jobId}: ${String(error)}`,
    );
  }
}
