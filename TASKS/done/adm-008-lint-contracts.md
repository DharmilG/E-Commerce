# adm-008 — component lint contracts and effect-warning cleanup

Status: done (2026-11-29).

`useAdminResource` now settles the mount request in a `.then` callback with an
`active` cancellation flag instead of calling an async loader directly from the
effect body. This removes the `react-hooks/set-state-in-effect` warning without
suppressing the rule.

Style-contract tests were updated to assert shadcn token names, the 2px focus
ring, `--input` field borders, `--muted` disabled faces and the `color-mix`
success tone. `admin-token-separation` now forbids both merchant-prefixed and
legacy admin-prefixed custom properties and asserts the dark block exists.

Verified: `pnpm lint` 0 errors 0 warnings; `pnpm test` 32 files / 123 tests;
`pnpm typecheck` clean.
