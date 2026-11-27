import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NAVIGATION_PATH,
  allowsExplicitUpstream,
  allowsMethod,
  resolveAdminRoute,
  upstreamPathFor,
} from "@/lib/storefront/allowlist";

const proxy = readFileSync(join(process.cwd(), "app", "api", "admin", "[...path]", "route.ts"), "utf8");

describe("admin route allowlist", () => {
  it("resolves static and dynamic routes", () => {
    expect(resolveAdminRoute("/api/admin/config/theme")?.kind).toBe("config-theme");
    expect(resolveAdminRoute("/api/admin/pages/about")?.params.pageKey).toBe("about");
    expect(resolveAdminRoute("/api/admin/products/sku-1/card-settings")?.params.id).toBe("sku-1");
    expect(resolveAdminRoute("/api/admin/orders/ord-9")?.params.id).toBe("ord-9");
  });

  it("matches reorder before a section id", () => {
    expect(resolveAdminRoute("/api/admin/sections/reorder")?.kind).toBe("sections-reorder");
    expect(resolveAdminRoute("/api/admin/sections/sec-1/clone")?.kind).toBe("sections-clone");
  });

  it("rejects unknown paths and disallowed methods", () => {
    expect(resolveAdminRoute("/api/admin/secret")).toBeNull();
    const theme = resolveAdminRoute("/api/admin/config/theme");
    expect(theme !== null && allowsMethod(theme, "PUT")).toBe(true);
    expect(theme !== null && allowsMethod(theme, "DELETE")).toBe(false);
  });

  it("maps navigation GET and PUT to the storefront BFF route only", () => {
    expect(NAVIGATION_PATH).toBe("/api/admin/config/navigation");
    const route = resolveAdminRoute(NAVIGATION_PATH);
    expect(route?.kind).toBe("config-navigation");
    expect(route !== null && allowsMethod(route, "GET")).toBe(true);
    expect(route !== null && allowsMethod(route, "PUT")).toBe(true);
    expect(route !== null && allowsMethod(route, "DELETE")).toBe(false);
    expect(upstreamPathFor("config-navigation", "GET")).toBe(NAVIGATION_PATH);
    expect(upstreamPathFor("config-navigation", "PUT")).toBe(NAVIGATION_PATH);
    expect(allowsExplicitUpstream(NAVIGATION_PATH, "GET")).toBe(true);
    expect(allowsExplicitUpstream(NAVIGATION_PATH, "PUT")).toBe(true);
    expect(allowsExplicitUpstream(NAVIGATION_PATH, "DELETE")).toBe(false);
    expect(proxy).toMatch(/extractNavigationWrite/);
    expect(proxy).not.toMatch(/v1\/cms\/navigation/);
  });
});
