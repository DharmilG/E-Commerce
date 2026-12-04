import { describe, expect, it } from "vitest";
import {
  changedKeys, contrastLabel, contrastRatio, controlFor, groupsForTab,
  parseColor, swatchValue, STUDIO_TABS,
} from "@/lib/theme/studio";
import { THEME_FIELDS } from "@/lib/config/model";

describe("theme studio model", () => {
  it("partitions every group into exactly one non-advanced tab", () => {
    const grouped = [...groupsForTab("palette"), ...groupsForTab("shape"), ...groupsForTab("components")];
    expect(grouped.length).toBeGreaterThan(0);
    expect(new Set(grouped.map((group) => group.id)).size).toBe(grouped.length);
    expect(groupsForTab("advanced")).toEqual([]);
    expect(STUDIO_TABS.map((tab) => tab.id)).toEqual(["palette", "shape", "components", "advanced"]);
  });

  it("derives a control for every canonical field", () => {
    for (const field of THEME_FIELDS) {
      expect(controlFor(field)).toMatch(/^(swatch|slider|select|switch|text)$/);
    }
  });

  it("detects changed keys and respects the inherit sentinel", () => {
    const base = { "palette.brand.brand": "#123456", "navbar.height": "64" };
    const draft = { "palette.brand.brand": "", "navbar.height": "64" };
    expect(changedKeys(draft, base)).toEqual(["palette.brand.brand"]);
  });

  it("computes WCAG contrast and swatch values without a dependency", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBe(21);
    expect(contrastLabel(contrastRatio("#777777", "#ffffff"))?.pass).toBe(false);
    expect(contrastRatio("url(evil)", "#ffffff")).toBeNull();
    expect(swatchValue("#abc")).toBe("#aabbcc");
    expect(parseColor("rgb(1, 2, 3)")).toEqual([1, 2, 3]);
  });
});
