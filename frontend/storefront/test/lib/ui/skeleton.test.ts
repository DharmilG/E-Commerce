import { describe, expect, it } from "vitest";
import { DEFAULT_SKELETON, resolveSkeleton, SKELETON_LIMITS } from "@/lib/ui/skeleton";

describe("skeleton resolver", () => {
  it("owns one default source", () => {
    expect(resolveSkeleton()).toEqual(DEFAULT_SKELETON);
    expect(resolveSkeleton({}, { lines: 3 }).lines).toBe(3);
    expect(resolveSkeleton({ lines: 2 }, { lines: 3 }).lines).toBe(2);
  });

  it("clamps numeric limits", () => {
    expect(resolveSkeleton({ height: -10 }).height).toBe(SKELETON_LIMITS.height.min);
    expect(resolveSkeleton({ height: 9999 }).height).toBe(SKELETON_LIMITS.height.max);
    expect(resolveSkeleton({ radius: 99 }).radius).toBe(SKELETON_LIMITS.radius.max);
    expect(resolveSkeleton({ lines: 99 }).lines).toBe(SKELETON_LIMITS.lines.max);
  });

  it("rejects unknown variants and blank widths", () => {
    expect(resolveSkeleton({ variant: "nope" as never }).variant).toBe(DEFAULT_SKELETON.variant);
    expect(resolveSkeleton({ width: "   " }).width).toBe(DEFAULT_SKELETON.width);
  });
});
