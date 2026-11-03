import { Controller } from '@nestjs/common';
import { Ctx, EventPattern, Payload, type KafkaContext } from '@nestjs/microservices';
import { KafkaEventHandler } from '@ecom/messaging/nest/consumer';
import { IndexerService } from '../indexer/indexer.service.js';
import { toHandlerOutcome } from './handler-outcome.js';
import type { SearchTopic } from './search-topics.js';

/**
 * The Kafka entry point for the index.
 *
 * One controller, one consumer, one commit protocol: each `@EventPattern`
 * string is a topic the single `ServerKafka` strategy subscribes to, so a new
 * topic is one method here plus one entry in `SEARCH_KAFKA_TOPICS` — never a
 * second consumer group with its own offsets.
 *
 * What lives here is only the topic list and the mapping to `IndexerService`.
 * Parsing, the retry ladder, the dead letters, the counters and the offset
 * commit all belong to `KafkaEventHandler`, which is shared with the other two
 * services and is the only place that protocol is written down.
 *
 * **`@Payload()` and `@Ctx()` are load-bearing.** A handler that declares no
 * parameter decorator is called with the payload only: `RpcContextCreator` falls
 * back to `DEFAULT_CALLBACK_METADATA`, which is a single `PAYLOAD` at index 0,
 * so a second positional parameter is `undefined` and every commit would fail
 * on `ctx.getMessage()`. That is the whole reason these two decorators are here
 * rather than plain arguments.
 *
 * `KafkaContext` stays visible on purpose (`srch-002`): the transport is a Nest
 * one, and hiding it behind an interface would put the type back in the package
 * where a service can no longer see which commit it is making. `ctx` is typed
 * `unknown` for two independent reasons: Nest 12's `@EventPattern` overload
 * declares the trailing handler parameter that way, and `unknown` compiles to
 * `Object` in `design:paramtypes`, which is the one thing that keeps the global
 * `ValidationPipe` from rebuilding the context through `class-transformer` —
 * `ValidationPipe#toValidate` skips `String` and `Object` and nothing else. The
 * context is asserted once, in `handle`.
 */
@Controller()
export class SearchConsumerController {
  constructor(
    private readonly events: KafkaEventHandler,
    private readonly indexer: IndexerService,
  ) {}

  @EventPattern('product.updated')
  async onProductUpdated(
    @Payload() raw: string,
    @Ctx() ctx: unknown,
  ): Promise<void> {
    await this.handle('product.updated', raw, ctx);
  }

  @EventPattern('category.updated')
  async onCategoryUpdated(
    @Payload() raw: string,
    @Ctx() ctx: unknown,
  ): Promise<void> {
    await this.handle('category.updated', raw, ctx);
  }

  @EventPattern('blog.updated')
  async onBlogUpdated(
    @Payload() raw: string,
    @Ctx() ctx: unknown,
  ): Promise<void> {
    await this.handle('blog.updated', raw, ctx);
  }

  @EventPattern('product.imported')
  async onProductImported(
    @Payload() raw: string,
    @Ctx() ctx: unknown,
  ): Promise<void> {
    await this.handle('product.imported', raw, ctx);
  }

  /**
   * `topic` is passed explicitly rather than read from the context so a
   * mistyped `@EventPattern` produces a wrong DLQ name in the tests instead of
   * quietly going to the right place.
   */
  private async handle(
    topic: SearchTopic,
    raw: string,
    ctx: unknown,
  ): Promise<void> {
    await this.events.run(
      ctx as KafkaContext,
      topic,
      raw,
      async (envelope) =>
        toHandlerOutcome(await this.indexer.handleEvent(envelope)),
    );
  }
}
