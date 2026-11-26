import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_VARS,
  resolveAdminNav,
  resolveDashboard,
  resolvePageKeys,
  resolveThemeVars,
  safeColor,
  type StorefrontConfig,
} from "@/lib/config/model";
import { resolveSectionRows } from "@/lib/sections/model";

const config: StorefrontConfig = {
  version: "2.0.0",
  theme: { primaryColor: "#abcdef", radiusPx: 99, status: "healthy" },
  navigation: [{ key: "theme", label: "Appearance" }, { pageKey: "about" }],
  footer: {},
  badges: [],
};

describe("config model", () => {
  it("resolves theme vars with flat-over-nested precedence and clamped radius", () => {
    const vars = resolveThemeVars(config.theme);
    expect(vars["--sf-color-primary"]).toBe("#abcdef");
    expect(vars["--sf-radius"]).toBe("32px");
    expect(resolveThemeVars({ colors: { primary: "#111" } })["--sf-color-primary"]).toBe("#111");
    expect(resolveThemeVars({})["--sf-color-primary"]).toBe(DEFAULT_THEME_VARS["--sf-color-primary"]);
  });

  it("rejects CSS injection in colour values", () => {
    expect(safeColor("#fff")).toBe("#fff");
    expect(safeColor("red; background:url(http://x)")).toBeNull();
    expect(resolveThemeVars({ primaryColor: "url(http://x)" })["--sf-color-primary"]).toBe(
      DEFAULT_THEME_VARS["--sf-color-primary"],
    );
  });

  it("overrides admin nav labels but keeps the route structure", () => {
    const nav = resolveAdminNav(config.navigation);
    expect(nav.find((item) => item.key === "theme")?.label).toBe("Appearance");
    expect(nav.some((item) => item.href === "/sections")).toBe(true);
  });

  it("derives page keys and dashboard status", () => {
    expect(resolvePageKeys(config)).toEqual(["theme", "about"]);
    expect(resolveDashboard(config)).toMatchObject({ version: "2.0.0", status: "healthy" });
  });

  it("builds preview links from the storefront origin", () => {
    const rows = resolveSectionRows([{ id: "hero", name: "Hero", published: true }], "http://localhost:3000/");
    expect(rows[0].previewUrl).toBe("http://localhost:3000/?section=hero");
    expect(rows[0].status).toBe("published");
  });
});
