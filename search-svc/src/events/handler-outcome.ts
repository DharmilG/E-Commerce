import type { KafkaHandlerOutcome } from '@ecom/messaging';
import type { HandleEventOutcome } from '../indexer/indexer.service.js';

/**
 * Translates the indexer's verdict into the shared consumer protocol's.
 *
 * The two shapes differ only in naming, and keeping them apart is deliberate:
 * `IndexerService` is the business half and should not have to know what a
 * transport does with its answer, while `KafkaEventHandler` should not have to
 * know what an index is. This is the single seam between them.
 *
 * `topic` is dropped from an `invalid` verdict because the dead letter already
 * carries the source topic — a second copy can only drift.
 */
export function toHandlerOutcome(
  outcome: HandleEventOutcome,
): KafkaHandlerOutcome {
  switch (outcome.kind) {
    case 'indexed':
      // The indexer distinguishes "indexed" from "skipped" (an older revision
      // lost to the one already in the index); the protocol keeps both.
      return { kind: 'applied', counter: outcome.status };
    case 'duplicate':
      return { kind: 'duplicate', eventId: outcome.eventId };
    case 'ignored':
      return { kind: 'ignored', reason: outcome.reason, type: outcome.type };
    case 'invalid':
      return { kind: 'invalid', stage: outcome.stage, error: outcome.error };
  }
}
