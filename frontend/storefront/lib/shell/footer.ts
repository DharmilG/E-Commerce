/**
 * Footer content resolver — one place that decides whether a footer document
 * actually carries anything a shopper can navigate.
 *
 * cms-svc answers an *unconfigured* footer with `{ footer: {}, configured:
 * false }` rather than a missing field, and the response schema accepts both.
 * Painting the CMS face for that object renders a footer with only a wordmark;
 * an empty footer is the same UX failure as a missing one, so it falls back
 * exactly like a service outage.
 */

import type { Footer } from "@ecom/contracts";

export function hasFooterContent(footer: Footer | null | undefined): boolean {
  if (footer === null || footer === undefined) return false;
  if ((footer.columns?.length ?? 0) > 0) return true;
  if ((footer.social?.length ?? 0) > 0) return true;
  if ((footer.legal?.length ?? 0) > 0) return true;
  const contact = footer.contact;
  if (contact === undefined) return false;
  return contact.email !== undefined || contact.phone !== undefined || contact.address !== undefined;
}