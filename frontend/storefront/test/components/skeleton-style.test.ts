import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");
const block = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${escaped}[^{}]*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
};

describe("skeleton style contract", () => {
  it("paints only through vars", () => {
    const base = block(".sf-skeleton");
    expect(base).toMatch(/background:\s*var\(--sf-skeleton-bg\)/);
    expect(css).toMatch(/--sf-skeleton-bg:\s*var\(--color-section-bg\)/);
    expect(css).toMatch(/--sf-skeleton-shine:\s*var\(--color-surface\)/);
  });

  it("uses transform shimmer and kills it under reduced motion", () => {
    expect(block("@keyframes sf-skeleton-shimmer")).toMatch(/transform:\s*translateX/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.sf-skeleton::after\s*\{[^}]*animation:\s*none/);
  });

  it("keeps hex out of component blocks and exposes state via data attr", () => {
    const component = readFileSync(join(process.cwd(), "components", "ui", "Skeleton.tsx"), "utf8");
    expect(component).toMatch(/data-skeleton=/);
    expect(component).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(css.slice(css.indexOf(".sf-skeleton")).split("@media")[0]).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  });
});
