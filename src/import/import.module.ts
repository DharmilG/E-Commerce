import { Module } from '@nestjs/common';
import {
  processImportRowJobSchema,
  TASK_QUEUES,
  type ProcessImportRowJob,
} from '@ecom/contracts';
import { createSqsTaskModule } from '@ecom/messaging/nest/tasks';
import { AuthModule } from '../auth/auth.module.js';
import { ImportController } from './import.controller.js';
import { ImportService } from './import.service.js';
import { ImportTaskPublisher } from './import-task-publisher.js';

/**
 * The row producer is available immediately; the poller is deferred to imp-003
 * so an enabled worker without a handler cannot boot. No Kafka code here.
 */
@Module({
  imports: [
    AuthModule,
    createSqsTaskModule<ProcessImportRowJob>({
      queue: TASK_QUEUES.importProcessRow,
      payloadSchema: processImportRowJobSchema,
      enabled: () => process.env.SQS_TASKS_ENABLED === 'true',
    }),
  ],
  controllers: [ImportController],
  providers: [ImportService, ImportTaskPublisher],
  exports: [ImportService],
})
export class ImportModule {}
