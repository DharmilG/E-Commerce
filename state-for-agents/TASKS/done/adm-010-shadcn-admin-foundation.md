# adm-010 — shadcn admin foundation and Inter

Status: done (2026-11-29).

Added admin-only dependencies: clsx, tailwind-merge, class-variance-authority,
@radix-ui/react-tabs, @radix-ui/react-separator, @radix-ui/react-progress,
lucide-react and @fontsource-variable/inter. The storefront has none of these.

Vendored `components/shadcn/`: Card, Badge, Tabs, Table, Skeleton, Separator,
Progress, with `cn` in `lib/shadcn/utils.ts`. Components use shadcn `data-slot`
and Tailwind utilities mapped to the neutral token block already in
`app/globals.css`. Added a token-driven `--surface-shadow` / `shadow-card`.

Inter Variable is bundled locally via `@fontsource-variable/inter` and applied
to body with tabular numerals (`.numeric`).

Verified: 33 files / 125 tests, pnpm lint 0 warnings, pnpm typecheck clean,
pnpm build (next build --webpack) green.
