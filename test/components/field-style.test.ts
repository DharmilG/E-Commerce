import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");
const block = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}[^{}]*\\{([^}]*)\\}`).exec(css);
  return match ? match[1] : "";
};

describe("field style contract", () => {
  it("resolves paint through tokens only", () => {
    for (const prop of [/background:\s*var\(--adm-color-surface\)/, /color:\s*var\(--adm-color-ink\)/, /border:\s*1px solid var\(--adm-color-border\)/]) {
      expect(block(".sf-field__input")).toMatch(prop);
    }
  });

  it("keeps focus and invalid states var-driven with no hex", () => {
    expect(block(".sf-field__input:focus-visible")).toMatch(/outline:\s*3px solid var\(--adm-focus-ring\)/);
    expect(block('.sf-field[data-invalid="true"] .sf-field__input')).toMatch(/var\(--adm-color-danger\)/);
    const withoutFallbacks = css.replace(/var\([^()]*\)/g, "");
    expect(withoutFallbacks.slice(withoutFallbacks.indexOf(".sf-field")).match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
});
