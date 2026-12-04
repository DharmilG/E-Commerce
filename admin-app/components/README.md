# Dumb component index

Every component below ships five artifacts: a model resolver in `lib/ui/*`, a
paint block in `app/globals.css`, the component file, this doc row, and a barrel
export in `components/ui/index.ts`. Contract, resolver-unit and style-contract
tests live in `test/components` and `test/lib`.

## Button (`components/ui/Button.tsx`)

1. **Purpose** â€” controlled action with explicit loading/disabled faces.
2. **Props** â€” `variant`, `size`, `loading`, `disabled`, `options`, native
   button attributes, children.
3. **Resolver** â€” `resolveButton(flat, options, flags)` in `lib/ui/button.ts`;
   flat > options > `DEFAULT_BUTTON`; unknown values fail closed.
4. **CSS** â€” `.sf-btn` paints through `--btn-*` / `shadcn tokens`; state via
   `data-state`, `data-variant`, `data-size`; disabled is a solid token, no
   opacity; hover gated by `:not([disabled])`.
5. **Tests** â€” `button.test.tsx`, `button-resolver.test.ts`,
   `button-style.test.ts`.

## Field (`components/ui/Field.tsx`)

1. **Purpose** â€” controlled text/password/number/textarea/select/toggle input.
2. **Props** â€” `label`, `name`, `value`, `onChange`, `kind`, `options`,
   `required`, `help`, `error`, `disabled`, `placeholder`, `rows`.
3. **Resolver** â€” `resolveField` in `lib/ui/field.ts`; flat > options >
   `DEFAULT_FIELD`.
4. **CSS** â€” `.sf-field__*` paints through tokens; `data-invalid` is the only
   invalid-state hook; label/error/help are linked by id.
5. **Tests** â€” `field.test.tsx`, `field-resolver.test.ts`,
   `field-style.test.ts`.

## Notice (`components/ui/Notice.tsx`)

1. **Purpose** â€” the six explicit read/save states: loading, empty, error,
   unauthorized, forbidden, success.
2. **Props** â€” `state`, `title`, `message`, `children`, `action`, `options`.
3. **Resolver** â€” `resolveNotice` in `lib/ui/notice.ts`; default copy is owned
   there; tone is derived from state.
4. **CSS** â€” `.sf-notice[data-state][data-tone]`; no transition on dead faces.
5. **Tests** â€” `notice.test.tsx`, `notice-resolver.test.ts`,
   `notice-style.test.ts`.

## Rows (`components/ui/Rows.tsx`)

1. **Purpose** â€” dumb data table with route-supplied cells and actions.
2. **Props** â€” `caption`, `columns`, `items` (`id`, `cells`, `href`, `actions`),
   `options`.
3. **Resolver** â€” `resolveRows` in `lib/ui/rows.ts`; flat columns win.
4. **CSS** â€” `.sf-rows__*` paints through tokens; `data-count`/`data-row-id`
   are the state hooks.
5. **Tests** â€” `rows.test.tsx`, `rows-resolver.test.ts`, `rows-style.test.ts`.


## Vendored shadcn primitives (`components/shadcn/*`)

1. **Purpose** — real shadcn v4 component source for the admin dashboard:
   Card, Badge, Tabs, Table, Skeleton, Separator, Progress, Button, Input,
   Label, Switch, Slider, Select, Accordion, Tooltip and ScrollArea.
2. **Props** — standard shadcn props plus `className`; `cn` in
   `lib/shadcn/utils.ts` merges classes with `tailwind-merge`.
3. **Resolver** — `badgeVariants` (cva) owns Badge variants; other primitives
   are resolver-free by design.
4. **CSS** — Tailwind utilities mapped to the shadcn neutral token block in
   `app/globals.css`; `data-slot` marks parts; no hex literals in components.
   Radix backs Tabs, Separator and Progress; state stays in `data-*`.
5. **Tests** — style contracts in `test/components/*`; dashboard model tests in
   `test/lib/dashboard-model.test.ts`. Storefront imports none of this.

## Theme composites (`components/theme/*`)

1. **Purpose** — `TokenRow` (swatch + validated text + inherit + changed),
   `ScaleSlider` (slider + numeric readout + sample), `ContrastBadge` (pure
   WCAG ratio). shadcn has no equivalent, so they are built from scratch.
2. **Props** — controlled values only; state lives in the ThemeStudio island.
3. **Resolver** — `lib/theme/studio.ts` derives controls, tab groups, changes
   and contrast without changing `THEME_FIELD_GROUPS` keys.
4. **CSS** — Tailwind utilities over the shadcn neutral tokens; `data-token`,
   `data-changed` and `data-inherited` expose state.
5. **Tests** — `test/lib/theme-studio.test.ts` and the theme editor contract tests.
