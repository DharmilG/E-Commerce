"use client";

import { usePathname } from "next/navigation";
import Breadcrumbs from "@/components/shell/Breadcrumbs";
import { resolveGlobalBreadcrumbs } from "@/lib/shell/globalBreadcrumbs";

/**
 * Global breadcrumb island — one crumb row for every route, including auth.
 *
 * Reads only the pathname, maps it through the pure resolver and renders the
 * existing dumb Breadcrumbs block. No fetch, no store, no local state. It is a
 * sibling of NavbarMount so its navigation-driven render never repaints the
 * navbar or footer.
 */
export default function BreadcrumbMount() {
  const pathname = usePathname();
  return (
    <div className="sf-global-crumbs">
      <Breadcrumbs items={resolveGlobalBreadcrumbs(pathname)} />
    </div>
  );
}
