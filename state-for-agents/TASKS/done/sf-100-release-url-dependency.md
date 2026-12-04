# sf-100 — release URL dependency

Status: done (2026-11-30). Vercel failed at `pnpm install` with ENOENT for `/ecom-contracts/ecom-contracts-2.2.0.tgz`. Published release assets v2.0.0, v2.2.0 and messaging 0.6.0; replaced 13 local `file:` specs with public release URLs; regenerated lockfiles; added engines.node. Clean install + `pnpm build`, 251 files / 1694 tests, tsc clean.
