import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const css = readFileSync(join(root, "app", "globals.css"), "utf8");
const block = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}[^{}]*\\{([^}]*)\\}`).exec(css);
  return match === null ? "" : match[1];
};
// Built at runtime so the assertion file does not flag itself as an offender.
const merchantPrefix = `--${"sf"}-`;
const merchantVar = new RegExp(merchantPrefix);
const previewSources = [
  "app/(admin)/_components/PreviewSurface.tsx",
  "components/admin/PreviewFrame.tsx",
  "components/admin/PreviewControls.tsx",
  "lib/preview/model.ts",
].map((file) => ({
  file,
  source: readFileSync(join(root, ...file.split("/")), "utf8"),
}));

describe("admin/storefront token separation", () => {
  it("paints the preview chrome only with admin vars", () => {
    expect(block(".sf-preview__wrap")).toMatch(/border:\s*1px solid var\(--adm-color-border\)/);
    expect(block(".sf-preview__wrap")).toMatch(/background:\s*var\(--adm-color-surface\)/);
    expect(block(".sf-preview__frame")).toMatch(/background:\s*var\(--adm-color-surface\)/);
    expect(block(".sf-preview__placeholder")).toMatch(/color:\s*var\(--adm-color-muted\)/);
    expect(block(".sf-preview[data-preview-state=\"unavailable\"] .sf-preview__wrap")).toMatch(
      /border-color:\s*var\(--adm-color-danger\)/,
    );
    expect(block(".sf-preview-controls__error")).toMatch(/color:\s*var\(--adm-color-danger\)/);
    expect(css).not.toMatch(merchantVar);
  });

  it("keeps merchant paint, inline styles and document.write out of admin source", () => {
    for (const { source } of previewSources) {
      expect(source).not.toMatch(merchantVar);
      expect(source).not.toMatch(/srcDoc|dangerouslySetInnerHTML|style=/);
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
    expect(css.replace(/var\([^()]*\)/g, "").slice(css.indexOf(".sf-preview")).match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });

  it("has no disabled opacity or enabled-only hover in the new blocks", () => {
    const previewBlocks = css.slice(css.indexOf(".sf-preview"), css.indexOf("@media (max-width: 760px)"));
    expect(previewBlocks).not.toMatch(/opacity/);
    expect(previewBlocks).not.toMatch(/:hover(?!:not)/);
  });
});
