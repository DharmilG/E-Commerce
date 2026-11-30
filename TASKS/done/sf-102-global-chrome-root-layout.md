# sf-102 — global chrome in root layout

Status: done (2026-11-30). Moved providers, NavbarMount, FooterMount, BreadcrumbMount and PageViewTracker to app/layout.tsx; (shop) layout keeps only .sf-shop. Added ChromeLink so internal chrome links use next/link. Browser check on localhost:3002 confirmed identical navbar/footer DOM nodes after a client route change.
