# adm-011 — Shopify-style dashboard shell

Status: done (2026-11-29).

Replaced the config-version card with a full `DashboardView`: header with
date-range tabs and a "Demo data" badge, hero metric (Net sales, 7-day
comparison), six KPI cards with sparklines, sales chart with previous-period
overlay, conversion funnel, needs-attention list, top products table, system
health strip (CPU/memory/disk, service chips, consumer lag, DLQ, backup,
commit), recent orders table and administration links.

All values come from the pure `lib/dashboard/model.ts` fixture and are
explicitly labelled demo; no fake number is presented as live data.

Verified in Chrome in light and dark themes at http://localhost:3001; full-page
screenshot shows the complete layout. 33 files / 125 tests, lint and typecheck
clean, production build green.
