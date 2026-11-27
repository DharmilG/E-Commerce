import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");
const rowsCss = [...css.matchAll(/\.sf-rows[^{]*\{([^}]*)\}/g)].map((match) => match[1]).join("\n");

describe("rows style contract", () => {
  it("paints through tokens and uses no hex", () => {
    expect(rowsCss).toMatch(/color:\s*var\(--adm-color-muted\)/);
    expect(rowsCss).toMatch(/border-bottom:\s*1px solid var\(--adm-color-border\)/);
    const withoutFallbacks = css.replace(/var\([^()]*\)/g, "");
    expect(withoutFallbacks.slice(withoutFallbacks.indexOf(".sf-rows")).match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
});
