import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");
const blocks = [...css.matchAll(/\.sf-notice[^{]*\{([^}]*)\}/g)].map((match) => match[1]).join("\n");

describe("notice style contract", () => {
  it("paints tones through vars", () => {
    expect(blocks).toMatch(/background:\s*var\(--adm-color-surface\)/);
    expect(blocks).toMatch(/border-color:\s*var\(--adm-color-danger\)/);
    expect(blocks).toMatch(/background:\s*var\(--adm-success-soft\)/);
  });

  it("has no motion hook on dead faces and no hex", () => {
    expect(css).not.toMatch(/\.sf-notice\[data-state="empty"\][^{]*\{[^}]*transition/);
    expect(css).not.toMatch(/\.sf-notice\[data-state="error"\][^{]*\{[^}]*transition/);
    const withoutFallbacks = css.replace(/var\([^()]*\)/g, "");
    expect(withoutFallbacks.slice(withoutFallbacks.indexOf(".sf-notice")).match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
});
