import { Inject, Injectable, Logger } from '@nestjs/common';
import { TASK_QUEUES, type SendEmailJob } from '@ecom/contracts';
import type { TaskQueuePort } from '@ecom/messaging';
import { SQS_TASK_QUEUE } from '@ecom/messaging/nest/tasks';

/**
 * The only bridge from a Kafka event to email work. The queue entry owns the
 * name, the DLQ and the retry policy; this class only supplies the job and its
 * idempotency key.
 */
@Injectable()
export class NotifyTaskPublisher {
  private readonly logger = new Logger(NotifyTaskPublisher.name);

  constructor(@Inject(SQS_TASK_QUEUE) private readonly tasks: TaskQueuePort) {}

  async enqueue(job: SendEmailJob): Promise<void> {
    await this.tasks.enqueue(TASK_QUEUES.notifySendEmail, {
      type: 'notify.send-email',
      idempotencyKey: job.idempotencyKey,
      payload: job,
    });
  }
}
