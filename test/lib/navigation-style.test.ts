import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
// Built at runtime: this assertion file must not flag its own literal.
const legacyVar = new RegExp(`--${"sf"}-`);
const css = readFileSync(join(root, "app", "globals.css"), "utf8");
const editor = readFileSync(
  join(root, "app", "(admin)", "navigation", "_components", "NavigationEditor.tsx"),
  "utf8",
);
const model = readFileSync(join(root, "lib", "navigation", "model.ts"), "utf8");
const page = readFileSync(join(root, "app", "(admin)", "navigation", "page.tsx"), "utf8");

function block(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}[^{}]*\\{([^}]*)\\}`).exec(css);
  return match ? match[1] : "";
}

describe("navigation editor style contract", () => {
  it("paints the editor only through admin tokens", () => {
    for (const selector of [".sf-nav-editor", ".sf-nav-group", ".sf-nav-item"]) {
      const face = block(selector);
      expect(face.length).toBeGreaterThan(0);
      expect(face).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
    expect(block(".sf-nav-item")).toMatch(/border:\s*1px solid var\(--adm-color-border\)/);
    expect(block(".sf-nav-group[data-promo=\"true\"]")).toMatch(/var\(--adm-color-primary\)/);
    expect(css).toMatch(/--adm-color-primary:\s*#/);
    expect(css).toMatch(/var\(--adm-color-ink\)/);
  });

  it("uses data attributes for state and has no disabled opacity or bare hover", () => {
    const navCss = css.slice(
      css.indexOf(".sf-nav-editor"),
      css.indexOf("@media (max-width: 760px)"),
    );
    expect(navCss).toMatch(/\.sf-nav-group\[data-promo="true"\]/);
    expect(navCss).toMatch(/\.sf-nav-item\[data-invalid="true"\]/);
    expect(navCss).toMatch(/\.sf-nav-item:focus-within/);
    expect(navCss).not.toMatch(/opacity/);
    expect(navCss).not.toMatch(/:hover/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });

  it("keeps navigation chrome on --adm-* and off service URLs and browser storage", () => {
    for (const source of [editor, model, page]) {
      expect(legacyVar.test(source)).toBe(false);
      expect(source).not.toMatch(/https?:\/\//);
      expect(source).not.toMatch(/localStorage|sessionStorage/);
      expect(source).not.toMatch(/v1\/cms|cms-svc|order-svc|STOREFRONT_ORIGIN|@ecom\/contracts/);
    }
    expect(editor).toMatch(/useAdminResource/);
    expect(editor).toMatch(/NAVIGATION_PATH/);
    expect(editor).toMatch(/--adm-color-muted/);
    expect(model).toMatch(/\/api\/admin\/config\/navigation/);
  });
});
