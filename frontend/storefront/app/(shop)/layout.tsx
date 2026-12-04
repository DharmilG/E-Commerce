/**
 * `(shop)` group layout — sf-051, full-bleed shell at sf-060, sf-074 (A15).
 *
 * One shell, no max-width: `.sf-shop` owns the page gutter through
 * `--sf-page-pad` (≤50px combined edge gap, design-system §4/§8), so `/products`,
 * the PDP, `/cart`, the CMS home and every section below align on the same edge
 * and none of them repeats a container. Adding a route is one page file with no
 * layout boilerplate — the seam's whole promise (§1).
 *
 * The navbar, breadcrumb and footer are in the ROOT layout, above both route
 * groups, so they stay mounted across `(shop)` ↔ `(auth)` navigation. This
 * layout only supplies the padded page container.
 */

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return <div className="sf-shop">{children}</div>;
}
