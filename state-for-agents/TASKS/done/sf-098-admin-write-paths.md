# sf-098 — admin BFF write paths

Status: done (2026-11-29).

Fixed every storefront /api/admin/* upstream that pointed at a public CMS route
or a non-existent catalog route:

- config/navigation PUT → /api/v1/cms/admin/navigation (GET stays public)
- config/footer PUT → /api/v1/cms/admin/footer (GET stays public)
- sections GET/POST + PATCH/DELETE → /api/v1/cms/admin/sections*
- new POST /api/admin/sections/reorder → CMS PATCH admin/sections/reorder
- new POST /api/admin/sections/:id/clone → CMS POST admin/sections/clone
- pages PUT → CMS PATCH admin/pages/:slug
- blogs GET/POST/PATCH/DELETE → /api/v1/cms/admin/blogs*
- badges GET → catalog-svc /api/v1/catalog/badges?activeOnly=false
- product card settings GET/PATCH → catalog product id read + PATCH with
  { cardSettings } (reuses the existing product row column)

All routes keep requireAdmin + sameOrigin checks and the copied HttpOnly cookies.
The admin still only knows our origin.

Verified: 251 files / 1694 tests, tsc clean, `next build --webpack` green.
Live: navigation PUT 200, footer PUT 200, section PATCH 200, blog POST 201,
blog DELETE 200, badges GET 200.
