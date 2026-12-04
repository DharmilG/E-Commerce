import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");
const blocks = [...css.matchAll(/\.sf-notice[^{]*\{([^}]*)\}/g)].map((match) => match[1]).join("\n");

describe("notice style contract", () => {
  it("paints tones through vars", () => {
    expect(blocks).toMatch(/background:\s*var\(--card\)/);
    expect(blocks).toMatch(/border-color:\s*var\(--destructive\)/);
    expect(blocks).toMatch(/background:\s*color-mix\(in oklch, var\(--chart-2\)/);
  });

  it("has no motion hook on dead faces and no hex", () => {
    expect(css).not.toMatch(/\.sf-notice\[data-state="empty"\][^{]*\{[^}]*transition/);
    expect(css).not.toMatch(/\.sf-notice\[data-state="error"\][^{]*\{[^}]*transition/);
    const withoutFallbacks = css.replace(/var\([^()]*\)/g, "");
    expect(withoutFallbacks.slice(withoutFallbacks.indexOf(".sf-notice")).match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
});
