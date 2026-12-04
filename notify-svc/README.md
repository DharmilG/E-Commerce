# notify-svc

Customer email delivery for the storefront. Owns the Postgres `notify` schema
(`email_logs` and `processed_events`) and, in later tasks, consumes four Kafka
events and runs an SQS send-email worker. No shopper-facing API.

Port **4080**. Local Postgres lives in `../ecom-infra/docker-compose.yml` and
shares the `ecom` database with the other services.

## Gates

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm test:e2e   # health skip paths; needs Postgres for the ready check
pnpm lint
pnpm build
```

## Database migrations

Apply in filename order:

- `db/001-notify-schema.sql` — the `notify` schema, `email_logs` and
  `processed_events`. `src/db/schema.spec.ts` pins this text.
- `db/002-backfill-outbox-envelope.sql` — rewrites **pending** `notify.outbox`
  rows written with contracts 1.x envelopes into the canonical 2.0.0 shape:
  `version` defaults to 1, `idempotencyKey` to the event id, the event name is
  taken from `type` (or the old `eventType`/`topic` alias), and the aliases are
  dropped. Published and failed rows are left untouched. The change only
  targets 1.x-shaped envelopes, so re-running it is a no-op. It is also a no-op
  on databases without a `notify.outbox` table — notify-svc owns no outbox
  today because it publishes no domain events — but it is safe to run ahead of
  the relay wherever such a table exists with legacy rows.

## Contract

`Documentation/services/notify.md` is the authority for transport ownership,
the schema shape and the health contract.
