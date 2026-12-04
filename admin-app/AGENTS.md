# AGENTS.md — admin-ui (per-repo constitution)

> Every file proposed in this repo cites a line below for where it lives.
> If no line fits, the structure — not the code — gets amended here first.
> Status: Active | Version 1.0 | Date: 2026-11-26

---

## 1. Identity

Next.js 16.3 + React 19 + TypeScript (strict) + Tailwind v4, matching the
storefront polyrepo conventions. This repo owns **admin UI + a thin BFF only**.
It has no database and never calls `cms-svc`, `catalog-svc`, `auth-svc`,
`order-svc`, Kafka or SQS directly — not even server-side. All data enters
through the storefront BFF. Shared contracts are local zod schemas in
`lib/storefront/schemas.ts`, versioned by the storefront's `/api/config/storefront`
`version` field. The only environment variable is `STOREFRONT_ORIGIN`.

## 2. Structure (the gradient: smart → pure → dumb)

```text
app/(auth)/signin/                 # sign-in route + its island
app/(admin)/<screen>/page.tsx      # server pages: fetch config, own headers
app/(admin)/<screen>/_components/  # route-colocated client islands ("use client")
app/(admin)/_components/           # group islands/hooks shared by admin routes
app/api/auth/<action>/route.ts     # login | logout | session: validate → forward → cookies
app/api/admin/[...path]/route.ts   # allowlist → guard → forward → cookies (one policy point)
app/api/config/storefront/route.ts # guarded config read
app/forbidden.tsx                  # 403 face for the role guard
proxy.ts                           # repo root; Next 16 name (never middleware.ts)
                                   # optimistic page guard only, no data fetching
lib/<domain>/*.ts                  # pure: types, DEFAULT_*, resolvers, schemas.
                                   # No React, no fetch, no framework imports
lib/storefront/client.ts           # the sanctioned exception: server-only thin
                                   # client to the storefront origin
lib/auth/session.ts                # server-only session read (cookie → `{ user }`)
lib/config/client.ts               # server-only config read
lib/http/                          # result.ts (types/readers), browser.ts (island →
                                   # this origin only, HttpOnly cookies, zod)
lib/bff/respond.ts                 # route-handler helpers (status, envelope, cookies)
components/ui/*.tsx                # dumb: props → JSX only
components/admin/*.tsx             # composed dumb blocks (PageHeader); no fetch/state
test/                              # mirrors source (test/lib ↔ lib, etc.)
```

A page is a server component that asks `lib/config/client.ts` for public config
and renders an island for anything mutable or private. The island calls only
`app/api/**` through `lib/http/browser.ts`. Adding a screen is one page plus one
island plus one allowlist row when the endpoint is new; if it needs a service
URL, the seam is wrong.

**Auth boundary:** the storefront sets `sf_at`/`sf_rt` as host-only HttpOnly
cookies. Because this app runs on a different origin, `app/api/auth/login`
forwards credentials to the storefront BFF and copies those two `Set-Cookie`
headers onto its own response; every later BFF call forwards the two names back.
JavaScript never reads or stores a token, and no cookie other than those two is
forwarded. Every admin page inherits the `app/(admin)/layout.tsx` role guard,
and every proxied admin call re-checks the role (defence in depth). `proxy.ts`
only redirects obvious signed-out navigations.

## 3. Dumb-component guide

1. **`props → JSX`.** No fetch, no store, no service/CMS imports in
   `components/ui` — ever. Controlled-only; the parent owns all state. There
   are no state exemptions in this repo.
2. **Flat props win over the options object**, object wins over resolver
   defaults; absent = inherit; reset deletes keys, never writes `null`.
   Numerics clamp to stated limits.
3. **Defaults live in exactly one place.** The resolver in `lib/ui/*` or
   `lib/config/model.ts` owns values; CSS fallbacks mirror them. `??` and
   fallbacks anywhere else need a reason at the site. A comment that merely
   restates the code is bloat; keep only rejected alternatives, external
   constraints or invariants the code cannot enforce.
4. **State reaches CSS only through `data-*` attrs** — never class toggles for
   state. Layout/positioning uses Tailwind utilities; paint/state/motion uses
   `.sf-*` CSS. No per-component CSS Modules.
5. **A11y is fixed, not customizable:** focus-visible ring, label association
   (`htmlFor`/`aria-describedby`), `role="alert"` for errors, real disabled
   attributes, `prefers-reduced-motion` kills motion.
6. **Every UI component ships five artifacts:** model section in `lib/ui`,
   CSS block in `app/globals.css`, component file, doc row in
   `components/README.md`, barrel export in `components/ui/index.ts`.

## 4. Tests (trio mandatory — no merges without all three)

1. **Contract** — rendered output + data attrs + linkage.
2. **Resolver-unit** — defaults, clamps, flat-over-object precedence.
3. **Style-contract** — paint resolves only through vars; hardcoded values in
   component blocks fail CI; disabled faces assert no motion.

Gate: `pnpm lint` + `pnpm typecheck` + `pnpm test` + `pnpm build`
(`next build --webpack`) all green, one commit.

## 5. Construct rules (reason-required vs hard-banned)

**Reason-required:** `??`/fallbacks outside a resolver · `!important` (comment +
follow-up plan) · `console.*` (use structured error state) · emojis in UI code.

**Hard-banned:** hex literals in `components/` · `localStorage` anywhere
(tokens stay out of JS) · `opacity` disabled faces (explicit solids only) ·
bare `:hover` on disabled selectors (gate with `:not([disabled])`) · direct
calls to any backend service, Kafka or SQS · silent fallbacks for load/save
failures (loading, empty, error, 401/403, validation and success are always
explicit states).

## 6. Screen contract

Every screen shows, explicitly: loading, empty, error, 401, 403, validation
failure and save success. `StateNotice` + `Notice` are the only read-state
faces; `useAdminResource` is the only mutation state owner. Content and theme
come from the config contract — never hardcoded catalogue copy.

Deferred until the storefront exposes endpoints: review moderation, theme
preview / A-B experiments. See `README.md`.

## 7. Learning Mode (always on)

1. State the approach before non-trivial code; one short question confirms it.
2. Explain unfamiliar territory before generating it; the first attempt stays
   yours.
3. Every design decision states its reason and one rejected alternative.
4. Senior-grade review of security, edge cases and conventions, unasked.
5. Diagnose before solving: read the error first, fix after.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
