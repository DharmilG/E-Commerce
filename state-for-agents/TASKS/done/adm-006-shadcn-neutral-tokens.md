# adm-006 — shadcn neutral tokens replace legacy chrome tokens

Status: done (2026-11-29).

Replaced the entire `admin-app/app/globals.css` token block with shadcn/ui's
`neutral` theme, copied verbatim: `:root`, `.dark`, full `@theme inline` mapping,
the derived radius scale and `@custom-variant dark`. No shadcn package was
installed; only the CSS token definitions were copied.

All `.sf-*` component blocks and admin TSX token references were moved from the
legacy admin-prefixed names to shadcn names. No legacy admin or merchant custom
property remains anywhere in `admin-app`.

Key decisions: one vocabulary, no alias layer; no new dependencies; radius
0.625rem with sm/md/lg/xl derived values; gutters use Tailwind v4 `--spacing`
so no duplicate spacing token was invented.

Verified: `pnpm test` 123 passed, `pnpm lint` 0 warnings, `pnpm typecheck` clean.
