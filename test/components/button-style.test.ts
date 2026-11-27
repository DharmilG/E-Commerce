import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");
const block = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}[^{}]*\\{([^}]*)\\}`).exec(css);
  return match ? match[1] : "";
};

describe("button style contract", () => {
  it("paints every face through vars", () => {
    const base = block(".sf-btn");
    expect(base).toMatch(/background:\s*var\(--btn-bg/);
    expect(base).toMatch(/color:\s*var\(--btn-text/);
    expect(base).toMatch(/border:\s*1px solid var\(--btn-border/);
    expect(block(".sf-btn[data-state=\"disabled\"]")).toMatch(/background:\s*var\(--adm-color-border\)/);
  });

  it("has no opacity disabled face or bare hover on disabled", () => {
    expect(block(".sf-btn[data-state=\"disabled\"]")).not.toMatch(/opacity/);
    expect(css).toMatch(/\.sf-btn:hover:not\(\[disabled\]\)/);
  });

  it("kills motion under reduced motion and keeps hex out of component blocks", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    const withoutFallbacks = css.replace(/var\([^()]*\)/g, "");
    const componentCss = withoutFallbacks.slice(withoutFallbacks.indexOf(".sf-btn"));
    const hexes = componentCss.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(hexes).toEqual([]);
  });
});
