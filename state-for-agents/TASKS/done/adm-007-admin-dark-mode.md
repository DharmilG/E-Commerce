# adm-007 — admin-only dark mode toggle

Status: done (2026-11-29).

Added `app/(admin)/_components/ThemeToggle.tsx` and wired it into `AdminShell`.
It toggles the `.dark` class on `<html>`, which activates the admin-only dark
token block. Storefront tokens live in a separate document and are unaffected.

Used `useSyncExternalStore` with an explicit listener set so the toggle avoids a
setState-in-effect warning and hydrates from the server snapshot. The dark
sidebar active token was set to the near-white neutral value instead of
shadcn's default blue, matching the requested near-black/white palette.

Verified in a live browser at `http://localhost:3001`: light and dark screenshots
show monochrome chrome, theme fields render, and the toggle reports its state
via `data-theme`.
