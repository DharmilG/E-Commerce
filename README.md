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

## Contract

`Documentation/services/notify.md` is the authority for transport ownership,
the schema shape and the health contract.
