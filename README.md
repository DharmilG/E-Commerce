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

## Contract

`Documentation/services/import.md` is the authority for transport ownership,
the schema shape and the health contract.
