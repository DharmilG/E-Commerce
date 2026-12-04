import { describe, expect, it } from "vitest";
import { resolveGlobalBreadcrumbs } from "@/lib/shell/globalBreadcrumbs";
import { resolveBreadcrumbs } from "@/lib/shell/pageHeader";

describe("global breadcrumbs", () => {
  it("returns no trail on home or invalid input", () => {
    expect(resolveGlobalBreadcrumbs("/")).toEqual([]);
    expect(resolveGlobalBreadcrumbs(null)).toEqual([]);
    expect(resolveGlobalBreadcrumbs("")).toEqual([]);
  });

  it("maps static and dynamic routes to the shared crumb shape", () => {
    expect(resolveGlobalBreadcrumbs("/signin")).toEqual([
      { label: "Home", href: "/" },
      { label: "Sign in", href: "/signin" },
    ]);
    expect(resolveGlobalBreadcrumbs("/products/running-x")).toEqual([
      { label: "Home", href: "/" },
      { label: "Products", href: "/products" },
      { label: "Product", href: "/products/running-x" },
    ]);
    const uuid = "01a21e49-05f2-768d-b24e-7eec496ca3d5";
    expect(resolveGlobalBreadcrumbs(`/account/orders/${uuid}`).at(-1)?.label).toBe("Details");
    expect(resolveGlobalBreadcrumbs("/about?x=1#top").at(-1)?.label).toBe("About");
  });

  it("feeds the existing resolver without a second implementation", () => {
    const crumbs = resolveBreadcrumbs(resolveGlobalBreadcrumbs("/cart"));
    expect(crumbs.at(-1)).toEqual({ label: "Cart", current: true });
  });
});
