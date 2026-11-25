import { Controller } from '@nestjs/common';
import {
  Ctx,
  EventPattern,
  Payload,
  type KafkaContext,
} from '@nestjs/microservices';
import { KafkaEventHandler } from '@ecom/messaging/nest/consumer';
import { NotifyEventHandler } from './handlers.js';

const ORDER_CREATED = 'order.created';
const CART_ABANDONED = 'cart.abandoned';
const USER_REGISTERED = 'user.registered';
const ORDER_STATUS_UPDATED = 'order.status.updated';

/** Four routes on one shared strategy; parsing and commits belong to the handler. */
@Controller()
export class NotifyConsumerController {
  constructor(
    private readonly events: KafkaEventHandler,
    private readonly handler: NotifyEventHandler,
  ) {}

  @EventPattern(ORDER_CREATED)
  async onOrderCreated(@Payload() raw: string, @Ctx() ctx: unknown): Promise<void> {
    await this.run(ctx, ORDER_CREATED, raw);
  }

  @EventPattern(CART_ABANDONED)
  async onCartAbandoned(@Payload() raw: string, @Ctx() ctx: unknown): Promise<void> {
    await this.run(ctx, CART_ABANDONED, raw);
  }

  @EventPattern(USER_REGISTERED)
  async onUserRegistered(@Payload() raw: string, @Ctx() ctx: unknown): Promise<void> {
    await this.run(ctx, USER_REGISTERED, raw);
  }

  @EventPattern(ORDER_STATUS_UPDATED)
  async onOrderStatusUpdated(@Payload() raw: string, @Ctx() ctx: unknown): Promise<void> {
    await this.run(ctx, ORDER_STATUS_UPDATED, raw);
  }

  private run(ctx: unknown, topic: string, raw: string): Promise<void> {
    return this.events.run(ctx as KafkaContext, topic, raw, (envelope) =>
      this.handler.handle(envelope),
    );
  }
}
