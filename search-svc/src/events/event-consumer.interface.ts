/**
 * The two things an event sink has to do, independent of the transport.
 *
 * The Kafka path no longer implements this: it is a `@EventPattern` controller
 * plus the shared protocol in `@ecom/messaging`, which has a richer contract
 * than start/stop (an offset per record, a dead letter, a commit). What is left
 * here is the shape the in-memory consumer satisfies, which is what the test
 * suites inject when they want an event applied without a broker.
 */
export interface IEventConsumer {
  start(): Promise<void>;
  stop(): Promise<void>;
}
