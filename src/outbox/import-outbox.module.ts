import { Global, Module } from '@nestjs/common';
import { createOutboxModule } from '@ecom/messaging/nest/outbox';
import { getPool } from '../db/pool.js';
import { ImportOutbox } from './import-outbox.js';

/** Owns import.outbox and its relay; the worker only names the schema. */
@Global()
@Module({
  imports: [
    createOutboxModule({
      schema: 'import',
      producer: 'import-svc',
      clientId: 'import-svc',
      pool: getPool,
    }),
  ],
  providers: [ImportOutbox],
  exports: [ImportOutbox],
})
export class ImportOutboxModule {}
