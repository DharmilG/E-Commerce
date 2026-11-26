import { describe, expect, it } from "vitest";
import { allowsMethod, resolveAdminRoute } from "@/lib/storefront/allowlist";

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
});
