import { describe, expect, it } from "vitest";
import { DASHBOARD_DEMO, sparkPoints } from "@/lib/dashboard/model";

describe("dashboard presentation model", () => {
  it("labels demo data explicitly and covers the merchant surfaces", () => {
    expect(DASHBOARD_DEMO.source).toBe("demo");
    expect(DASHBOARD_DEMO.hero.key).toBe("net-sales");
    expect(DASHBOARD_DEMO.range).toContain("7 days");
    expect(DASHBOARD_DEMO.metrics.length).toBeGreaterThanOrEqual(6);
    expect(DASHBOARD_DEMO.attention.some((item) => item.tone === "critical")).toBe(true);
    expect(DASHBOARD_DEMO.ops.services.length).toBeGreaterThan(0);
  });

  it("maps a series into bounded SVG points", () => {
    const points = sparkPoints([1, 2, 3]);
    expect(points.split(" ")).toHaveLength(3);
    for (const point of points.split(" ")) {
      const [x, y] = point.split(",").map(Number);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(120);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(32);
    }
    expect(sparkPoints([])).toBe("");
  });
});
