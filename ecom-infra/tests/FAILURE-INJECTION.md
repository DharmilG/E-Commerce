# tst-002 — failure injection / P0 regression gate

```powershell
cd E:\E-Commerce\ecom-infra
pnpm e2e:faults
```

The gate starts the seven service processes itself, rebases consumer offsets to
the current log end, and restores every fault in a `finally` block. A failure to
restore is printed loudly; it is never treated as a pass.

| Injection | How it is injected | Expected result |
|---|---|---|
| Kafka down | `docker compose stop kafka`, real checkout, then `start kafka` | checkout succeeds, `order.created` stays in the outbox, then publishes and is claimed by cart/catalog/notify/analytics |
| Duplicate delivery | Re-produce the identical `order.created` envelope | each group offset advances, but order/cart/email counts do not move |
| Malformed payload | Produce a truncated JSON record to `order.created` | a new `order.created.dlq` record carries the run marker, all four group offsets advance, no side effect |
| Redis down | `docker compose stop redis`, checkout with a fresh key | 5xx `IDEMPOTENCY_UNAVAILABLE` and no new order row; Redis restored |
| DB failure after capture | Temporary BEFORE INSERT trigger on `"order".orders` that rejects a marked checkout | non-2xx and no new payment row; trigger and function dropped |
| Global invariant | SQL left join | zero captured payments without an order |

The gate does **not** mutate any service repo. It uses the service's own notify
migration and the same in-memory ESM shims as `pnpm e2e:flow` for the two live
service defects documented in [E2E-HARNESS.md](E2E-HARNESS.md).

## Live result (2026-11-26)

`pnpm e2e:faults` executed every injection and restored Kafka and Redis:

| Injection | Result |
|---|---|
| Kafka down, lossless outbox | PASS — checkout 201 while broker stopped, outbox `pending`, then published |
| Recovery claim by all four groups | **FAIL** — cart, catalog and notify reclaimed; analytics-svc did not reclaim after the broker restart (reproduced twice) |
| Duplicate delivery | PASS — all active group offsets advanced, order/email counts unchanged |
| Malformed payload | PASS — DLQ +3, run marker found in `order.created.dlq`, active groups advanced |
| Redis down | PASS — 503 `IDEMPOTENCY_UNAVAILABLE`, zero new orders; Redis restored |
| DB failure after capture | PASS — trigger installed (1), 503 `CHECKOUT_UNAVAILABLE`, payments 335→335; trigger dropped |
| No orphan captured payments | PASS — 0 |

The gate exits non-zero because of the analytics recovery failure. That is a
service defect, not a harness skip; no service repo was edited to hide it.

## What this environment cannot inject

- A real payment-provider capture failure: `payment.provider: 'mock'` is the
  only provider wired locally, so "failure after capture" is simulated at the
  order-insert boundary, not at the provider.
- A network partition between services (only whole-container stop/start is
  available here).
- A real AWS SQS outage: LocalStack can be stopped, but that would also remove
  the notify worker's queue and is outside this gate's restore contract.
- A durable DB crash/recovery: the trigger injection exercises transaction
  rollback, not process or volume loss.
