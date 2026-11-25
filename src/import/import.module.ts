import { Module } from '@nestjs/common';
import {
  processImportRowJobSchema,
  TASK_QUEUES,
  type ProcessImportRowJob,
} from '@ecom/contracts';
import { createSqsTaskModule } from '@ecom/messaging/nest/tasks';
import { AuthModule } from '../auth/auth.module.js';
import { ImportOutboxModule } from '../outbox/import-outbox.module.js';
import {
  IMPORT_ROW_HANDLER,
  ImportWorkerModule,
} from '../worker/worker.module.js';
import { ImportController } from './import.controller.js';
import { ImportService } from './import.service.js';
import { ImportTaskPublisher } from './import-task-publisher.js';

/**
 * The row producer and poller share one queue. The poller is opt-in so a local
 * run without LocalStack stays quiet; the outbox relay follows the same rule.
 */
@Module({
  imports: [
    AuthModule,
    ImportOutboxModule,
    createSqsTaskModule<ProcessImportRowJob>({
      queue: TASK_QUEUES.importProcessRow,
      payloadSchema: processImportRowJobSchema,
      handlerToken: IMPORT_ROW_HANDLER,
      imports: [ImportWorkerModule],
      enabled: () => process.env.SQS_TASKS_ENABLED === 'true',
    }),
  ],
  controllers: [ImportController],
  providers: [ImportService, ImportTaskPublisher],
  exports: [ImportService],
})
export class ImportModule {}
