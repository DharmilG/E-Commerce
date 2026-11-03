/**
 * Which indexing failures are terminal.                                    srch-004
 *
 * A constraint breach is deterministic: the row that owns the key belongs to
 * another entity, so redelivering the same event reaches the same verdict. It is
 * therefore exactly the case `translateError` exists for — dead-letter it on the
 * first attempt instead of walking the retry ladder first.
 *
 * That is not a tuning question. The ladder sleeps, and a member that is still
 * asleep when its broker session expires is evicted: the coordinator then refuses
 * both the dead letter and the offset commit that waits on it, and the partition
 * re-delivers the same record forever. One poisoned row took the whole index down
 * that way, with every unit and e2e suite green throughout.
 *
 * The index itself no longer permits the collision — `db/004` made
 * `(document_type, id)` the primary key, which is what `ON CONFLICT` arbitrates.
 * This mapping is the reason a future breach of any other constraint is a parked
 * record in the DLQ rather than a stalled partition.
 */

/** Postgres `unique_violation`: the SQLSTATE every constraint breach carries. */
const UNIQUE_VIOLATION = '23505';

/** DLQ reason. Named here so the README, the tests and the code agree on it. */
export const INDEX_CONSTRAINT_VIOLATION = 'index-constraint-violation';

export function translateIndexError(error: unknown): string | null {
  // `pg` attaches the SQLSTATE to the error object, and the repository rethrows
  // it untouched — `withTransaction` rolls back and propagates the original.
  const code = (error as { code?: unknown } | null)?.code;

  return code === UNIQUE_VIOLATION ? INDEX_CONSTRAINT_VIOLATION : null;
}
