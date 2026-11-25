import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  parseEventPayload,
  readEventEnvelope,
  type CartAbandonedPayload,
  type OrderCreatedPayload,
  type OrderStatusUpdatedPayload,
  type SendEmailJob,
  type UserRegisteredPayload,
} from '@ecom/contracts';
import type { KafkaHandlerOutcome } from '@ecom/messaging/nest/consumer';
import { getPool } from '../db/pool.js';
import { ProcessedEventsStore } from '../db/processed-events.store.js';
import { NotifyTaskPublisher } from './task-publisher.js';

const TOPICS = [
  'order.created',
  'cart.abandoned',
  'user.registered',
  'order.status.updated',
] as const;

type Topic = (typeof TOPICS)[number];

const SUBJECTS: Record<Topic, string> = {
  'order.created': 'Your order is confirmed',
  'cart.abandoned': 'You left something behind',
  'user.registered': 'Welcome to the shop',
  // The contract has no dedicated status template yet; see the note below.
  'order.status.updated': 'An update on your order',
};

/**
 * Maps four domain events to one SQS email job each.
 *
 * The claim and the email_logs row commit together; the job is enqueued after
 * the commit. If SQS refuses it, the claim is compensated so Kafka redelivery
 * can try again. If commit fails after an enqueue, the worker's unique
 * idempotency key drops the second send.
 *
 * `order.status.updated` reuses the `order-confirmation` template: the contract
 * defines only three templates, and the idempotency key includes the event id,
 * so a status notice is one distinct job. A dedicated template is a contracts
 * change, not a change here.
 */
@Injectable()
export class NotifyEventHandler {
  private readonly logger = new Logger(NotifyEventHandler.name);
  private readonly claims = new ProcessedEventsStore();

  constructor(private readonly tasks: NotifyTaskPublisher) {}

  async handle(raw: unknown): Promise<KafkaHandlerOutcome> {
    let envelope: ReturnType<typeof readEventEnvelope>;
    try {
      envelope = readEventEnvelope(raw);
    } catch (error) {
      return { kind: 'invalid', stage: 'envelope', error: describe(error) };
    }
    if (!TOPICS.includes(envelope.type as Topic)) {
      return { kind: 'ignored', reason: 'not-subscribed', type: envelope.type };
    }

    const topic = envelope.type as Topic;
    let job: SendEmailJob;
    let userId: string | null;
    let aggregateId: string;
    try {
      const parsed = parseEventPayload(topic, envelope.payload);
      ({ job, userId, aggregateId } = this.map(topic, parsed, envelope.id));
    } catch (error) {
      this.logger.warn(`Invalid ${topic} payload: ${describe(error)}`);
      return { kind: 'invalid', stage: 'payload', error: describe(error) };
    }

    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      if (!(await this.claims.claim(client, envelope.id, topic))) {
        await client.query('ROLLBACK');
        return { kind: 'duplicate', eventId: envelope.id };
      }
      await client.query(
        `INSERT INTO notify.email_logs
           (id, user_id, aggregate_id, subject, template, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [randomUUID(), userId, aggregateId, SUBJECTS[topic], job.template, job.idempotencyKey],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    try {
      await this.tasks.enqueue(job);
    } catch (error) {
      // SQS never accepted the job, so let the record be redelivered. Both
      // deletes are best-effort; the unique key is the final guard anyway.
      const compensation = await getPool().connect();
      try {
        await compensation.query(
          'DELETE FROM notify.processed_events WHERE event_id = $1',
          [envelope.id],
        );
        await compensation.query(
          'DELETE FROM notify.email_logs WHERE idempotency_key = $1',
          [job.idempotencyKey],
        );
      } finally {
        compensation.release();
      }
      throw error;
    }

    return { kind: 'applied' };
  }

  private map(
    topic: Topic,
    parsed: unknown,
    eventId: string,
  ): { job: SendEmailJob; userId: string | null; aggregateId: string } {
    const idempotencyKey = `event:${eventId}`;
    switch (topic) {
      case 'order.created': {
        const p = parsed as OrderCreatedPayload;
        return {
          userId: p.userId,
          aggregateId: p.orderId,
          job: {
            template: 'order-confirmation',
            userId: p.userId,
            orderId: p.orderId,
            idempotencyKey,
          },
        };
      }
      case 'cart.abandoned': {
        const p = parsed as CartAbandonedPayload;
        return {
          userId: p.userId,
          aggregateId: p.cartId,
          job: {
            template: 'cart-abandoned',
            ...(p.userId ? { userId: p.userId } : {}),
            cartId: p.cartId,
            idempotencyKey,
          },
        };
      }
      case 'user.registered': {
        const p = parsed as UserRegisteredPayload;
        return {
          userId: p.userId,
          aggregateId: p.userId,
          job: { template: 'welcome', userId: p.userId, idempotencyKey },
        };
      }
      case 'order.status.updated': {
        const p = parsed as OrderStatusUpdatedPayload;
        return {
          userId: null,
          aggregateId: p.orderId,
          job: {
            template: 'order-confirmation',
            orderId: p.orderId,
            idempotencyKey,
          },
        };
      }
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
