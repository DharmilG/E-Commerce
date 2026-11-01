import { Controller } from '@nestjs/common';
import {
  Ctx,
  EventPattern,
  Payload,
  type KafkaContext,
} from '@nestjs/microservices';
import { KafkaEventHandler } from '@ecom/messaging/nest';
import { OrderCreatedHandler } from './order-created.handler.js';

/** The topic this consumer subscribes to, in one place for the DLQ name. */
const ORDER_CREATED = 'order.created';

/**
 * The `order.created` route on the shared Nest Kafka transport.
 *
 * One controller, one consumer, one commit protocol: the `@EventPattern` string
 * is the topic the single `ServerKafka` strategy subscribes to, so a second
 * topic (`ca-010`'s `order.status.updated`, for instance) is one more method
 * here rather than a second consumer group with its own offsets.
 *
 * Everything else — parsing, the retry ladder, the dead letter, the counters and
 * the offset commit — belongs to `KafkaEventHandler`, which is shared with
 * catalog-svc and search-svc.
 *
 * **`@Payload()` and `@Ctx()` are load-bearing.** A handler that declares no
 * parameter decorator is called with the payload only: `RpcContextCreator` falls
 * back to `DEFAULT_CALLBACK_METADATA`, which is a single `PAYLOAD` at index 0,
 * so a second positional parameter would be `undefined` and every commit would
 * fail on `ctx.getMessage()`. `ctx` is typed `unknown` because Nest 12's
 * `@EventPattern` overload declares it that way, and because `unknown` compiles
 * to `Object` in `design:paramtypes` — the one thing that keeps the global
 * `ValidationPipe` from rebuilding the context through `class-transformer`.
 */
@Controller()
export class CartConsumerController {
  constructor(
    private readonly events: KafkaEventHandler,
    private readonly handler: OrderCreatedHandler,
  ) {}

  @EventPattern(ORDER_CREATED)
  async onOrderCreated(
    @Payload() raw: string,
    @Ctx() ctx: unknown,
  ): Promise<void> {
    // `topic` is passed rather than read from the context so a mistyped
    // `@EventPattern` shows up as a wrong DLQ name in the tests.
    await this.events.run(ctx as KafkaContext, ORDER_CREATED, raw, (envelope) =>
      this.handler.handle(envelope),
    );
  }
}
