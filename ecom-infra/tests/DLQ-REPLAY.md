# inf-006 — bounded order.created.dlq replay

```powershell
pnpm dlq:replay:dry                                  # safe default
node scripts/dlq/replay.mjs --guard-only             # guard evidence only
pnpm dlq:replay -- --dry-run --from-replay-offset     # only unhandled records
node scripts/dlq/replay.mjs --execute --acknowledge-drain --discard-legacy --max-messages 10000
```

The tool is deliberately asymmetric. **Dry run is the default**: it reads at
most `--max-messages` records (1..10000, default 50), classifies them, reconciles
counters and prints a sample. It never produces to `order.created` and never
commits a DLQ offset. `--execute` requires `--acknowledge-drain` and a green
guard; no gate in this repo passes that flag. `--from-replay-offset` reads only
records after the dedicated replay group's committed offsets, so a post-drain
dry run proves zero unhandled records remain.

## Guard

Replay is refused (exit 2) unless **every** order.created consumer proves the
bounded ladder:

- `@ecom/messaging` version >= 0.5.0 (the release that added `retryBudgetMs`),
  read from each service's exact dependency pin;
- a compiled `RETRY_BUDGET_MS = 20_000` wired as `retryBudgetMs: RETRY_BUDGET_MS`
  in the artifact actually started on this host.

The guard prints per-service evidence. It cannot attest remote deployments from
this repo; an operator must verify those separately before approving a drain.
The four consumers checked are cart, catalog, notify and analytics.

## Counters and reconciliation

Dry run reports `read`, `canonical`, `legacy`, `other`, `duplicateIds`,
`replayable`, plus zeroed mutating counters. Invariants:
`read = canonical + legacy + other` and
`canonical = replayable + duplicateIds`. Execute additionally reports
`replayed`, `duplicate`, `skipped`, `parked`, `committed`, and requires
`read = replayed + duplicate + skipped + parked`; `committed` may include
explicitly discarded legacy records only when `--discard-legacy` was passed.
A failed reconciliation exits non-zero.

Most accumulated records are legacy envelopes (`topic`/`eventType` alongside
`type`). Because contracts 2.0 consumers reject those, they are classified as
`legacy` and skipped, not blindly republished — a raw replay would recreate the
same backlog. Only canonical envelopes with an idempotency key are replayable.

Execute commits only the contiguous settled prefix of each partition using a
dedicated `ecom-dlq-replay` group offset. Without `--discard-legacy`, legacy and
malformed records are skipped but not committed, so they stay visible. With it,
the operator explicitly accepts destructive cleanup: those records are counted
as `skipped` and the offsets advance past them without republishing. Kafka log
end offsets do not shrink when a consumer group advances; "drained to zero"
means the replay group's lag is zero and a `--from-replay-offset` dry run reads
nothing, not that the topic was deleted.

## Live drain (operator-approved, 2026-11-26)

Command:

```powershell
pnpm dlq:replay -- --execute --acknowledge-drain --discard-legacy --max-messages 10000
```

Depth before/after (sum of log end offsets): **3,679 / 3,679**. The log does not
shrink on consumer offset commit; the replay group now sits at the log end on
all three partitions (lag 0):

| Partition | Replay group offset | Log end |
|---|---|---|
| 0 | 1228 | 1228 |
| 1 | 1228 | 1228 |
| 2 | 1223 | 1223 |

Final counters: `read 3679`, `canonical 3`, `legacy 3666`, `other 10`,
`duplicateIds 1`, `replayable 2`, `replayed 2`, `duplicate 1`, `skipped 3676`,
`parked 0`, `committed 3679`. Reconciliation PASS. An earlier attempt replayed
the same two canonical records but failed to commit because Kafka's reset CLI
expects `topic:partition`, not `--partition`; that was fixed in the tool and the
run repeated. No DLQ deletion happened outside the tool.

Post-drain `pnpm dlq:replay -- --dry-run --from-replay-offset` read **0** records
and reconciled PASS. After restarting all four consumers and running the live
load/browser suites, the DLQ end offsets were unchanged (1228 / 1228 / 1223),
the replay group still had lag 0 on every partition, and cart/catalog/notify/
analytics each showed lag 0 on `order.created`. No new dead letters appeared
from the same offsets. The task's drain criteria are therefore met in the
logical sense (group at log end, no new dead letters); the Kafka log itself is
not deleted and its end offsets remain 3,679 until retention expires.
