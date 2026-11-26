# Dumb component index

Every component below ships five artifacts: a model resolver in `lib/ui/*`, a
paint block in `app/globals.css`, the component file, this doc row, and a barrel
export in `components/ui/index.ts`. Contract, resolver-unit and style-contract
tests live in `test/components` and `test/lib`.

## Button (`components/ui/Button.tsx`)

1. **Purpose** — controlled action with explicit loading/disabled faces.
2. **Props** — `variant`, `size`, `loading`, `disabled`, `options`, native
   button attributes, children.
3. **Resolver** — `resolveButton(flat, options, flags)` in `lib/ui/button.ts`;
   flat > options > `DEFAULT_BUTTON`; unknown values fail closed.
4. **CSS** — `.sf-btn` paints through `--btn-*` / `--sf-color-*`; state via
   `data-state`, `data-variant`, `data-size`; disabled is a solid token, no
   opacity; hover gated by `:not([disabled])`.
5. **Tests** — `button.test.tsx`, `button-resolver.test.ts`,
   `button-style.test.ts`.

## Field (`components/ui/Field.tsx`)

1. **Purpose** — controlled text/password/number/textarea/select/toggle input.
2. **Props** — `label`, `name`, `value`, `onChange`, `kind`, `options`,
   `required`, `help`, `error`, `disabled`, `placeholder`, `rows`.
3. **Resolver** — `resolveField` in `lib/ui/field.ts`; flat > options >
   `DEFAULT_FIELD`.
4. **CSS** — `.sf-field__*` paints through tokens; `data-invalid` is the only
   invalid-state hook; label/error/help are linked by id.
5. **Tests** — `field.test.tsx`, `field-resolver.test.ts`,
   `field-style.test.ts`.

## Notice (`components/ui/Notice.tsx`)

1. **Purpose** — the six explicit read/save states: loading, empty, error,
   unauthorized, forbidden, success.
2. **Props** — `state`, `title`, `message`, `children`, `action`, `options`.
3. **Resolver** — `resolveNotice` in `lib/ui/notice.ts`; default copy is owned
   there; tone is derived from state.
4. **CSS** — `.sf-notice[data-state][data-tone]`; no transition on dead faces.
5. **Tests** — `notice.test.tsx`, `notice-resolver.test.ts`,
   `notice-style.test.ts`.

## Rows (`components/ui/Rows.tsx`)

1. **Purpose** — dumb data table with route-supplied cells and actions.
2. **Props** — `caption`, `columns`, `items` (`id`, `cells`, `href`, `actions`),
   `options`.
3. **Resolver** — `resolveRows` in `lib/ui/rows.ts`; flat columns win.
4. **CSS** — `.sf-rows__*` paints through tokens; `data-count`/`data-row-id`
   are the state hooks.
5. **Tests** — `rows.test.tsx`, `rows-resolver.test.ts`, `rows-style.test.ts`.
