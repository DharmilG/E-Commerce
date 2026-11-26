# inf-006 — bounded order.created.dlq replay

```powershell
pnpm dlq:replay:dry                                  # safe default
node scripts/dlq/replay.mjs --guard-only             # guard evidence only
node scripts/dlq/replay.mjs --execute --acknowledge-drain  # needs explicit approval
```

The tool is deliberately asymmetric. **Dry run is the default**: it reads at
most `--max-messages` records (1..1000, default 50), classifies them, reconciles
counters and prints a sample. It never produces to `order.created` and never
commits a DLQ offset. `--execute` requires both `--execute` and
`--acknowledge-drain`; no gate in this repo passes the second flag.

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

Dry run reports `read`, `canonical`, `legacy`, `duplicateIds`, `replayable`,
plus zeroed mutating counters. Invariants: `read = canonical + legacy` and
`canonical = replayable + duplicateIds`. Execute additionally reports
`replayed`, `duplicate`, `skipped`, `parked`, `committed`, and requires
`read = replayed + duplicate + skipped + parked` and `committed <= replayed`.
A failed reconciliation exits non-zero.

Most accumulated records are legacy envelopes (`topic`/`eventType` alongside
`type`). Because contracts 2.0 consumers reject those, they are classified as
`legacy` and skipped, not blindly republished — a raw replay would recreate the
same backlog. Only canonical envelopes with an idempotency key are replayable.

Execute commits only the contiguous replayed prefix of each partition using a
dedicated `ecom-dlq-replay` group offset; parked or skipped records remain
visible for the next bounded run.

## Status

Dry run and guard were exercised against the live DLQ (3,673 records across
three partitions). A real drain was **not** performed: it is destructive and
needs explicit operator approval. This task remains unverified for the drain
acceptance criteria ("drains to zero", "no new dead letters from the same
offsets").
