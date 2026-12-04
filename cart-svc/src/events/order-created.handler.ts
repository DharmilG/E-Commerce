import { Injectable, Logger } from '@nestjs/common';
import {
  parseEventPayload,
  readEventEnvelope,
  type OrderCreatedPayload,
} from '@ecom/contracts';
import type { KafkaHandlerOutcome } from '@ecom/messaging/nest/consumer';
import { ProcessedEventsStore } from '@ecom/messaging/nest/consumer';
import { ZodError } from 'zod';
import { CartRepository } from '../cart/cart.repository.js';

const ORDER_CREATED = 'order.created';

const MAX_ERROR_LENGTH = 300;
const MAX_ISSUES = 3;

/**
 * Converts the buyer's cart when their checkout succeeded (`ca-009`).
 *
 * This replaces the internal HTTP bridge checkout used to call
 * (`POST /cart/internal/carts/:userId/convert`). The bridge was a
 * non-transactional cross-service write: order-svc could report a confirmed
 * order while the conversion was still in flight, retried by hand, or lost to a
 * deploy. An event is the durable version of the same request.
 *
 * Everything happens in **one** transaction:
 *
 *   claim(eventId) → duplicate? → convertForOrder → no cart? → applied
 *
 * so an event id is either fully processed or not processed at all, and a
 * redelivery can never convert a second, freshly created cart. That last part
 * is the whole reason the claim and the conversion share the transaction: with
 * the claim alone, a crash between them would leave the cart active forever;
 * converting first and claiming after would convert twice.
 *
 * The two "nothing to do" answers are deliberately different:
 *
 *   * `duplicate` — this event id was applied before. Not a failure.
 *   * `ignored`/`no-active-cart` — the claim *commits*, because a shopper who
 *     never had a cart (or whose cart another delivery already converted) is
 *     ordinary, and retrying it would never succeed. It is therefore not a dead
 *     letter either.
 */
@Injectable()
export class OrderCreatedHandler {
  private readonly logger = new Logger(OrderCreatedHandler.name);

  constructor(
    private readonly carts: CartRepository,
    private readonly processed: ProcessedEventsStore,
  ) {}

  async handle(raw: unknown): Promise<KafkaHandlerOutcome> {
    let envelope: ReturnType<typeof readEventEnvelope>;
    try {
      // 2.0.0 reads only the canonical shape: a raw record must already carry
      // type, version and idempotencyKey. A missing field is invalid, not
      // something to infer from `topic`/`eventType` or from `id`.
      envelope = readEventEnvelope(raw);
    } catch (error) {
      return { kind: 'invalid', stage: 'envelope', error: describe(error) };
    }

    if (envelope.type !== ORDER_CREATED) {
      // Defensive: the consumer subscribes to one topic, and an event we have no
      // use for is committed rather than dead-lettered.
      return {
        kind: 'ignored',
        reason: 'not-subscribed',
        type: envelope.type,
      };
    }

    let payload: OrderCreatedPayload;
    try {
      payload = parseEventPayload(ORDER_CREATED, envelope.payload);
    } catch (error) {
      return { kind: 'invalid', stage: 'payload', error: describe(error) };
    }

    const eventId = envelope.id;

    return this.carts.withTransaction(async (client) => {
      const claimed = await this.processed.claim(
        client,
        eventId,
        ORDER_CREATED,
      );
      if (!claimed) {
        return { kind: 'duplicate', eventId };
      }

      const cart = await this.carts.convertForOrder(client, payload.userId);
      if (!cart) {
        this.logger.log(
          `Order ${payload.orderId}: nothing to convert, user ${payload.userId} has no active cart`,
        );
        return { kind: 'ignored', reason: 'no-active-cart' };
      }

      this.logger.log(
        `Order ${payload.orderId}: converted cart ${cart.id} for user ${payload.userId}`,
      );
      return { kind: 'applied' };
    });
  }
}

function describe(error: unknown): string {
  if (error instanceof ZodError) {
    const issues = error.issues
      .slice(0, MAX_ISSUES)
      .map((issue) => {
        const path = issue.path.map(String).join('.') || '<root>';
        return `${path}: ${issue.message}`;
      })
      .join('; ');
    const rest = error.issues.length - MAX_ISSUES;
    return clip(rest > 0 ? `${issues} (+${rest} more)` : issues);
  }

  return clip(error instanceof Error ? error.message : String(error));
}

function clip(text: string): string {
  return text.length > MAX_ERROR_LENGTH
    ? `${text.slice(0, MAX_ERROR_LENGTH)}…`
    : text;
}
