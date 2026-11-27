import { describe, expect, it } from "vitest";
import {
  ADMIN_NAV,
  buildThemePayload,
  isEmptyThemeConfig,
  readThemeDraft,
  resolveDashboard,
  resolvePageKeys,
  safeColor,
  validateThemeDraft,
  type StorefrontConfig,
} from "@/lib/config/model";
import { resolveSectionRows } from "@/lib/sections/model";

const config: StorefrontConfig = {
  configVersion: "2.2.0",
  revision: 7,
  theme: { "--color-brand": "#abcdef", "--radius-card": 32, "--nb-bg": "#ffffff" },
  palette: { brand: { brand: "#123456", brandWash: "" }, radii: { radiusCard: 12 } },
  navigation: [{ key: "theme", label: "Appearance" }, { pageKey: "about" }],
  footer: {},
  badges: [],
};

describe("config model", () => {
  it("reads the authored palette first and resolved vars only as a fallback", () => {
    const draft = readThemeDraft(config);
    expect(draft["palette.brand.brand"]).toBe("#123456");
    expect(draft["palette.radii.radiusCard"]).toBe("12");
    expect(draft["navbar.bg"]).toBe("#ffffff");
    expect(draft["palette.brand.brandHover"]).toBe("");
  });

  it("builds nested theme groups and preserves the empty-string sentinel", () => {
    const base = readThemeDraft(config);
    const payload = buildThemePayload(
      {
        ...base,
        "palette.brand.brand": "#000000",
        "navbar.bg": "",
        "palette.type.fsBody": "14",
      },
      base,
    );
    expect(payload).toMatchObject({
      palette: { brand: { brand: "#000000" }, type: { fsBody: 14 } },
      navbar: { bg: "" },
    });
    const brand = (payload.palette as Record<string, unknown>).brand as Record<string, unknown>;
    expect(brand.brandWash).toBeUndefined();
    const keys = Object.keys(payload);
    expect(keys.every((key) => ["palette", "navbar", "filterRail", "drawer", "marquee", "grid", "productCard"].includes(key))).toBe(true);
    expect(keys).not.toContain("primaryColor");
    expect(keys).not.toContain("fontFamily");
  });

  it("validates nested values and reports field-keyed feedback", () => {
    const errors = validateThemeDraft({
      "palette.brand.brand": "url(evil)",
      "palette.radii.radiusCard": "25",
      "palette.type.fontSans": "Inter; background:url(evil)",
      "palette.scrim.soft": "rgba(0, 0, 0, 0.4)",
      "palette.brand.brandHover": "",
    });
    expect(Object.keys(errors).sort()).toEqual([
      "palette.brand.brand",
      "palette.radii.radiusCard",
      "palette.type.fontSans",
    ]);
    expect(validateThemeDraft({})).toEqual({});
  });

  it("treats an absent palette and resolved map as empty", () => {
    expect(isEmptyThemeConfig({ ...config, theme: {}, palette: {} })).toBe(true);
    expect(isEmptyThemeConfig(config)).toBe(false);
  });

  it("rejects CSS injection in colour values", () => {
    expect(safeColor("#fff")).toBe("#fff");
    expect(safeColor("red; background:url(http://x)")).toBeNull();
    expect(safeColor("url(http://x)")).toBeNull();
  });

  it("keeps admin navigation labels static even when CMS labels disagree", () => {
    expect(ADMIN_NAV.find((item) => item.key === "theme")?.label).toBe("Theme");
    expect(ADMIN_NAV.some((item) => item.href === "/sections")).toBe(true);
  });

  it("derives page keys and reports the string config version on the dashboard", () => {
    expect(resolvePageKeys(config)).toEqual(["theme", "about"]);
    expect(resolveDashboard(config)).toMatchObject({ version: "2.2.0", status: "connected" });
  });

  it("builds preview links from the storefront origin", () => {
    const rows = resolveSectionRows([{ id: "hero", name: "Hero", published: true }], "http://localhost:3000/");
    expect(rows[0].previewUrl).toBe("http://localhost:3000/?section=hero");
    expect(rows[0].status).toBe("published");
  });
});
