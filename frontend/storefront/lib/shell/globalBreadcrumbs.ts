/**
 * Global breadcrumb resolver — pure route → crumb trail.
 *
 * The chrome owns one crumb row for every route, so this resolver returns the
 * SAME `BreadcrumbItem[]` shape the existing `resolveBreadcrumbs` /
 * `Breadcrumbs` pair already consumes. No fetch, no CMS, no React.
 *
 * Static routes get human labels; dynamic segments get a semantic label for
 * known parents (product, article, order) and never a raw UUID.
 */

import type { BreadcrumbItem } from "./pageHeader";

const STATIC_LABELS: Readonly<Record<string, string>> = {
  products: "Products",
  cart: "Cart",
  checkout: "Checkout",
  account: "Account",
  wishlist: "Wishlist",
  compare: "Compare",
  blog: "Blog",
  about: "About",
  terms: "Terms",
  privacy: "Privacy",
  signin: "Sign in",
  signup: "Sign up",
  forgot: "Forgot password",
  orders: "Orders",
};

const DETAIL_LABELS: Readonly<Record<string, string>> = {
  products: "Product",
  blog: "Article",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function titleCase(segment: string): string {
  return segment
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim();
}

function labelFor(segment: string, parent: string | undefined): string {
  if (UUID.test(segment)) return "Details";
  if (STATIC_LABELS[segment] !== undefined) return STATIC_LABELS[segment];
  if (parent !== undefined && DETAIL_LABELS[parent] !== undefined) return DETAIL_LABELS[parent];
  return titleCase(segment) || "Details";
}

/** Home is the first crumb on every non-home route. */
export function resolveGlobalBreadcrumbs(pathname: string | null | undefined): BreadcrumbItem[] {
  if (typeof pathname !== "string") return [];
  const clean = pathname.split("?")[0].split("#")[0];
  const segments = clean.split("/").filter((part) => part.length > 0);
  if (segments.length === 0) return [];

  const items: BreadcrumbItem[] = [{ label: "Home", href: "/" }];
  let href = "";
  segments.forEach((segment, index) => {
    href += `/${segment}`;
    items.push({
      label: labelFor(segment, index > 0 ? segments[index - 1] : undefined),
      href,
    });
  });
  return items;
}
