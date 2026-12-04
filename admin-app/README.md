# Admin UI (`admin-app`)

Next.js 16.3 / React 19 / TypeScript strict / Tailwind v4 admin surface for the
storefront. It owns UI and a thin BFF only: no database, no service URLs, no
Kafka/SQS, no tokens in JavaScript.

## Run

```bash
cp .env.example .env.local   # STOREFRONT_ORIGIN=http://localhost:3000
pnpm install
pnpm dev                     # http://localhost:3001 (set PORT if 3000 is busy)
```

Gates:

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

`pnpm build` uses `next build --webpack` to match the storefront's merge gate.

### Deployment behind the Nginx edge

Nginx proxies `/admin` to upstream port **4100**. Run the production admin app
with `PORT=4100` (`PORT=4100 pnpm start` after `pnpm build`); `pnpm dev` on 3001
is only for local development. Configure the edge to forward `X-Forwarded-Proto:
https` — the admin BFF uses it to promote the copied HttpOnly cookies to
`SameSite=None; Secure` for the cross-origin setup, and to reject cross-site
writes via `Origin` / `Sec-Fetch-Site` checks.

## Architecture

- `app/(admin)/*` — server pages with a role guard in the group layout;
  mutable UI lives in route-colocated `_components` islands.
- `lib/*` — pure resolvers/zod schemas; only `lib/storefront/client.ts`,
  `lib/auth/session.ts` and `lib/config/client.ts` touch the network or
  framework request APIs.
- `components/shadcn/*` — vendored shadcn v4 primitives (Card, Badge, Tabs,
  Table, Skeleton, Separator, Progress) with `cn` in `lib/shadcn/utils.ts`.
  Admin-only: the storefront has none of these dependencies. Inter Variable is
  bundled locally through `@fontsource-variable/inter`.
- `app/(admin)/_components/DashboardView.tsx` — Shopify-style dashboard shell;
  values come from `lib/dashboard/model.ts` and are explicitly labelled demo
  until the analytics read APIs land.
- `components/ui/*` — dumb props → JSX; paint in `.sf-*` CSS from the app's
  own static shadcn `neutral` tokens (`--background`, `--foreground`, `--primary`,
  `--border`, `--radius`, …), layout in Tailwind, state in `data-*`. Merchant
  config never reaches admin chrome.
- Islands call this origin only (`lib/http/browser.ts`). Route handlers forward
  to the storefront (`lib/storefront/client.ts`) with zod-validated responses.
- Theme/navigation preview uses a storefront-rendered iframe. The island asks
  this origin for a storefront-minted token (`GET
  /api/admin/preview/token?expiresIn=300`), loads the storefront with
  `?preview=<token>`, and posts a versioned config patch (semver-like
  `configVersion`, numeric `revision`, sparse `theme`/`navigation` fields) to
  that document with an exact target origin. Revert is local; only Save writes
  through the guarded BFF. Admin chrome keeps the shadcn token paint; merchant
  vars exist only inside the storefront document.

### Auth bridge

The storefront owns the session in host-only HttpOnly cookies `sf_at`/`sf_rt`.
Since the admin app is a different origin:

1. `POST /api/auth/login` validates the body, forwards it to the storefront
   BFF, then copies the two auth `Set-Cookie` headers onto its own response.
   Behind the TLS edge (detected via `X-Forwarded-Proto: https`) those copies
   are rewritten to `SameSite=None; Secure` so the cross-origin browser sends
   them back; any `Domain` attribute is stripped so the cookies stay host-only.
2. Every later request forwards **only** those two cookie names upstream.
3. `app/(admin)/layout.tsx` calls `/api/auth/session` and requires an admin
   role; `proxy.ts` only performs the cheap signed-out redirect, and every
   BFF handler re-checks the role. 403 renders `app/forbidden.tsx`.
4. All cookie-authenticated mutations (`login`, `logout`, `/api/admin/*`)
   require `Origin` to match this origin and `Sec-Fetch-Site` to be
   `same-origin` or `none`; a cross-site fetch is rejected with 403 before any
   upstream request.

## Consumed storefront contract

- `GET /api/config/storefront` (optional `preview {tokenUrl, queryParam, headerName}` metadata) → contracts 2.2.0
- `GET /api/admin/preview/token?expiresIn=300` → `{token, expiresAt}`; used only as `?preview=<token>` on the storefront iframe
  `{configVersion, revision, theme (resolved vars), palette?, navigation,
  footer, badges}`; the deprecated numeric `version` alias maps to `revision`.
- `GET /api/admin/config/theme` reads that public config endpoint;
  `PUT /api/admin/config/theme` forwards `{configVersion, theme}` to
  `/api/v1/cms/admin/settings/global` with only the nested `theme` groups.
- `GET/PUT /api/admin/config/navigation`, `/footer`
- `GET/POST/PATCH/DELETE /api/admin/sections`, plus `POST .../sections/reorder`
  and `POST .../sections/:id/clone` when supported (404 is shown explicitly as
  “not supported by this CMS”)
- `GET/PUT /api/admin/pages/:pageKey`
- `GET/POST/PATCH/DELETE /api/admin/blogs`
- `GET/PATCH /api/admin/products/:id/card-settings`
- `GET /api/admin/badges`
- `GET /api/admin/orders`, `GET /api/admin/orders/:id`
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session`

Response shapes are pinned with zod in `lib/storefront/schemas.ts`. Collection
endpoints accept either a bare array or a named envelope and normalise it in
one place; a mismatch is reported as `CONTRACT_MISMATCH`, never silently
defaulted.

## Screens (v1)

Sign-in · dashboard (string config version + status + links) · theme (nested
palette and component groups from contracts 2.2.0) · navigation ·
footer · sections (create/edit/reorder/clone/publish/delete + preview link) ·
pages list · page settings · blogs · catalog (badges + product-card settings) ·
orders list · order detail.

Every screen shows loading, empty, error, 401, 403, validation failure and save
success explicitly. Admin labels come from the config contract where available;
route structure is admin chrome and stays local.

## Deferred

- **Review moderation** — no storefront moderation endpoint in the v1 contract.
- **Theme preview / A-B experiments** — preview is now wired through the
  storefront BFF preview-token route and a storefront-rendered iframe. A-B
  experiments remain deferred: no experiment endpoint exists in the contract.

## Assumptions to verify against the parallel storefront build

- Admin role strings accepted: `admin`, `ADMIN`, `ROLE_ADMIN` (`lib/auth/roles.ts`).
- `GET /api/auth/session` exists on the storefront (it is present in the
  storefront repo) and returns `{ user: { id, email, roles } }`. If the admin
  endpoints are built with a different session contract, only
  `lib/storefront/schemas.ts` and `lib/auth/session.ts` should change.
- Section preview URLs use `previewUrl`/`href` when supplied, otherwise
  `${STOREFRONT_ORIGIN}/?section=<id>` (`lib/sections/model.ts`).
- Badge settings are read-only in v1 because only `GET /api/admin/badges` is in
  the contract.

### Theme Studio

`app/(admin)/theme/_components/ThemeStudio.tsx` replaces the flat token form
with four tabs (Palette, Shape & type, Components, Advanced), collapsible token
groups, swatch + validated text controls, inherit switches, changed-only
filtering, search, raw JSON import/export and WCAG contrast badges. Field keys
still come from `THEME_FIELD_GROUPS`; preview patches reuse the existing
`buildThemePayload` so the BFF write path is unchanged. The preview pane is
sticky on desktop.
