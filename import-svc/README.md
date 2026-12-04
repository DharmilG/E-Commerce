# import-svc

Product import for the storefront. Owns the Postgres `import` schema
(`import_jobs` and `import_rows`). The upload API, the SQS row producer and the
`product.imported` publisher arrive in imp-002 and imp-003. No shopper-facing
API in this scaffold.

Port **4070**. Local Postgres lives in `../ecom-infra/docker-compose.yml` and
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

- `db/001-import-schema.sql` — the `import` schema, `import_jobs` and
  `import_rows`. `src/db/schema.spec.ts` pins this text.
- `db/002-import-outbox.sql` — the transactional outbox and its envelope checks.
  `src/db/outbox-schema.spec.ts` pins this text.
- `db/003-backfill-outbox-envelopes.sql` — rewrites **pending** `import.outbox`
  rows written with contracts 1.x envelopes into the canonical 2.0.0 shape:
  `version` defaults to 1, `idempotencyKey` to the event id, the event name comes
  from `type` (or the old `eventType`/`topic` alias), and both aliases are
  dropped. Published and failed rows are left untouched. The predicate only
  matches 1.x-shaped envelopes, so re-running is a no-op. Apply it before the
  relay starts with `@ecom/contracts` 2.0.0 / `@ecom/messaging` 0.6.0: the relay
  publishes the stored bytes as-is and 2.0.0 consumers reject the old aliases.
  `src/db/backfill-outbox-envelopes.spec.ts` pins this text.

There is no runtime fallback. Producers build the envelope through
`@ecom/messaging`'s `buildEventEnvelope` and
`src/outbox/import-outbox.spec.ts` asserts that no 1.x alias reaches the table;
the SQL above is the only place 1.x shapes are understood, and it runs once,
before the relay.

## Contract

`Documentation/services/import.md` is the authority for transport ownership,
the schema shape and the health contract.
