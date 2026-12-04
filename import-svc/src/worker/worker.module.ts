import { Module } from '@nestjs/common';
import type { ProcessImportRowJob } from '@ecom/contracts';
import type { TaskHandler } from '@ecom/messaging';
import { ImportRowHandler } from './import-row.handler.js';

export const IMPORT_ROW_HANDLER = Symbol('IMPORT_ROW_HANDLER');

@Module({
  providers: [
    ImportRowHandler,
    {
      provide: IMPORT_ROW_HANDLER,
      inject: [ImportRowHandler],
      useFactory:
        (handler: ImportRowHandler): TaskHandler<ProcessImportRowJob> =>
        async (job) => {
          // Resolving deletes the message; the row lock and outbox write make a
          // redelivery a no-op.
          await handler.handle(job);
        },
    },
  ],
  exports: [IMPORT_ROW_HANDLER],
})
export class ImportWorkerModule {}
