# Per-repo CI templates (inf-004)

These files are **templates owned by ecom-infra**, not installed hooks. No
workflow was written into another repo and no webhook or CI setting was touched
on any remote. The repo owner copies:

- `reusable-build.yml` → `.github/workflows/reusable-build.yml`
- `<repo>.yml` → `.github/workflows/ci.yml`

The caller selects repo-specific commands; the reusable workflow owns the gate.

## The gate

```
checkout → install pnpm/Node → pnpm install --frozen-lockfile
         → lint → TEST → build → build+push image
```

`Test (blocks image push)` has no `continue-on-error`, and the push step is
downstream of it. A red test therefore cannot publish an image. Pull requests
run lint/test/build only; an immutable `:0.1.0-<github.sha>` tag is pushed on a
master push when a `REGISTRY_TOKEN` secret is present. The tag is the same pin
shape recorded in `../VERSIONS.env`, so rollback stays a one-line edit there.

`storefront-ui` has no linter (Next 16 removed `next lint`), so its caller makes
`tsc --noEmit` part of the blocking test step and passes a no-op lint command.
`admin-app` is reserved ahead of adm-001; its gate will fail until the repo is
scaffolded, which is the honest state for a repo that does not exist yet.
