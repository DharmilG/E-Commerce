# Observability runbook (inf-005)

Thresholds come from `Documentation/10.Observability.md §4`. Metrics come from
`scripts/observability/collect.mjs`; alarm rules are in `alarms.json`. There is
no Prometheus server in v1 — the collector is a scrape target / custom-metric
source, and the same series feed the CloudWatch alarms.

```powershell
pnpm observe                        # print Prometheus exposition to stdout
node scripts/check-observability.mjs  # static gate: rules reference real series
```

## Stuck outbox

**Symptom.** `ecom_outbox_oldest_pending_age_seconds{store="..."}` above 300s
for 5 minutes. A committed domain change has an event that never left the
service; consumers cannot see work they were never told about.

1. Identify the store from the label. Postgres: `auth`, `cart`, `catalog`,
   `order`, `import`. Mongo: `cms`.
2. Check the relay is alive and holding the correct lock. Postgres uses a
   session advisory lock per schema; Mongo uses the `cms_outbox_locks` lease
   document. A lock held past one batch means a relay crashed mid-claim.
3. Read the parked rows and their `last_error`:
   ```sql
   select event_type, status, attempts, last_error, created_at
   from cart.outbox where status in ('pending', 'failed')
   order by created_at limit 20;
   ```
   ```js
   db.getSiblingDB('ecom_cms').cms_outbox
     .find({ status: { $in: ['pending','failed'] } }).sort({ created_at: 1 }).limit(20)
   ```
4. If the cause is a Kafka outage, restore the broker and let the relay's
   `locked_until` lease expire — rows become claimable again without a reaper.
   Do not reset `attempts` to "help" it: five attempts is the bounded ladder.
5. If `status = 'failed'` with a malformed envelope, the row is deliberately
   parked. Fix the producer, write a corrected event through the producer's
   own outbox, and only then archive the bad row. **Never delete a pending
   row** — it is the only record of a committed side effect.

Recovery is confirmed when the oldest pending age returns to zero and the
`ecom_outbox_failed_rows` gauge stops growing.

## Relay lock and failed rows

**Symptom.** `ecom_outbox_failed_rows{store="..."}` above zero for 5 minutes,
or `ecom_outbox_relay_lock_held{store="..."}` still 1 after one batch should
have completed. A failed row is a lost event until someone republishes it; a
lease held too long usually means a relay died mid-claim.

- The failed-row gauge is emitted per producer: `auth`, `cart`, `catalog`,
  `order`, `import` and Mongo `cms`. It counts `status = 'failed'` rows, which
  are parked after five attempts and intentionally never swept by inf-008.
- Postgres advisory locks cannot be inspected without acquiring one, so the
  observable is the newest active per-row `locked_until` lease;
  `ecom_outbox_relay_lease_seconds` is its remaining time. Mongo reads the
  `cms_outbox_locks` lease document directly. Both use the same dashboard.
- A `lock_held` alert that clears on its own after the lease expires still
  warrants a look: the relay that held it may have crashed. Check container
  restarts and the relay's last published offset before dismissing it.
- To recover a parked row, fix the producer/contract cause, republish through
  the producer's own outbox, and confirm the gauge returns to zero. Do not
  flip `status` by hand — the envelope is validated at write time.

## DLQ replay

**Symptom.** `ecom_kafka_dlq_depth` or `ecom_sqs_dlq_depth` above zero for 5
minutes. A message reached a DLQ, so its side effect did not happen.

Kafka `.dlq` twins:

1. Confirm the depth with the external cross-check before trusting the metric:
   `docker exec ecom-kafka /opt/kafka/bin/kafka-get-offsets.sh --bootstrap-server localhost:9092 --topic order.created.dlq`
2. Read a sample with `kafka-console-consumer.sh` and classify each record:
   invalid known payload, malformed JSON, or a retry ladder that exhausted.
   Unknown event types are ignored on purpose and must not be replayed.
3. Replay from a dedicated tool that writes to the **source** topic with the
   original aggregate id as the key. The consumer's `processed_events` row
   makes a duplicate already-applied event a no-op, so replay is idempotent by
   construction. Never replay into the DLQ itself.
4. Reconcile the `accepted` / `duplicate` / `committed` counters before and
   after. A drain that produces new dead letters from the same offsets means
   the underlying bug is still deployed — stop and fix it.
5. `inf-006` owns the accumulated `order.created.dlq` backlog; do not start
   that drain until every consumer has the bounded retry ladder deployed.

SQS task DLQs:

1. `ApproximateNumberOfMessagesVisible` on `<queue>-dlq` is the depth.
2. Start a redrive from the DLQ to its source queue. SQS moves messages; it
   does not copy them, so a failed redrive leaves the source of truth intact.
3. The worker's `processed_events` key makes a repeated job a no-op.

## Consumer lag

**Symptom.** `ecom_kafka_consumer_lag` grows for 10 minutes, or
`ecom_kafka_uncommitted` is 1 for a partition.

1. Resolve the group id. It must be exactly the service name — a `-server`
   twin means two groups split the partitions and neither sees every record.
2. Cross-check with
   `docker exec ecom-kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group <group>`.
   Compare `CURRENT-OFFSET` and `LOG-END-OFFSET` with the exported series.
3. `-1` (reported as `ecom_kafka_uncommitted`) means never committed, not zero
   lag. Treat it as "stopped": look for a crashed pod, a stalled side effect,
   or a `KafkaConsumerStalledError` from a failed DLQ write. The service must
   not commit past a lost record.
4. Check the total sleep of the retry ladder against the consumer session
   timeout. A 31s ladder inside a 30s session evicts the member and re-delivers
   forever — the failure mode behind `srch-004` / ADR 44.
5. Confirm recovery when lag returns to zero **and** `lastCommit` advances.
   Lag without an advancing commit is a stopped consumer, not a caught-up one.

Two endpoints expose the same counters in-process:
`GET /api/v1/catalog/internal/consumer-stats` and
`GET /api/v1/search/internal/consumer-stats` (both require `x-service-key`).
cart-svc has the counters but no route yet; use the CLI cross-check there.
