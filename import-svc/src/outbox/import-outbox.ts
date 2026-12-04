import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ProductImportedPayload } from '@ecom/contracts';
import type { OutboxStorePort, Queryable } from '@ecom/messaging';
import { OUTBOX_STORE } from '@ecom/messaging/nest/outbox';

/** ADR-events: the outbox write happens in the row's transaction. */
@Injectable()
export class ImportOutbox {
  constructor(
    @Inject(OUTBOX_STORE) private readonly store: OutboxStorePort<Queryable>,
  ) {}

  record(
    client: Queryable,
    payload: ProductImportedPayload,
    occurredAt: Date,
  ): Promise<string> {
    return this.store.write(client, {
      topic: 'product.imported',
      eventId: randomUUID(),
      aggregateType: 'product',
      aggregateId: payload.productId,
      occurredAt,
      payload,
    });
  }
}
