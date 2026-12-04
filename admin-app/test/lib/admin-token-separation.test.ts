import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function sourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path));
    else if (/\.(ts|tsx|css|md)$/.test(entry)) files.push(path);
  }
  return files;
}

const root = process.cwd();
// Built at runtime so this assertion file does not flag itself as an offender.
const legacyPrefix = `--${"sf"}-`;
const legacyVar = new RegExp(legacyPrefix);
const adminPrefix = `--${"adm"}-`;
const adminVar = new RegExp(adminPrefix);
const css = readFileSync(join(root, "app", "globals.css"), "utf8");
const shell = readFileSync(join(root, "app", "(admin)", "_components", "AdminShell.tsx"), "utf8");
const layout = readFileSync(join(root, "app", "(admin)", "layout.tsx"), "utf8");
const model = readFileSync(join(root, "lib", "config", "model.ts"), "utf8");

describe("admin chrome token separation", () => {
  it("uses shadcn theme tokens and no merchant or legacy admin vars in admin source", () => {
    const dirs = ["app", "components", "lib", "test"];
    const merchantOffenders = dirs.flatMap((dir) =>
      sourceFiles(join(root, dir)).filter((file) => legacyVar.test(readFileSync(file, "utf8"))),
    );
    const legacyAdminOffenders = dirs.flatMap((dir) =>
      sourceFiles(join(root, dir)).filter((file) => adminVar.test(readFileSync(file, "utf8"))),
    );
    expect(merchantOffenders).toEqual([]);
    expect(legacyAdminOffenders).toEqual([]);
    expect(css).toMatch(/--foreground:\s*oklch\(/);
    expect(css).toMatch(/--radius:\s*0\.625rem/);
    expect(css).toMatch(/var\(--foreground\)/);
    expect(css).toMatch(/@custom-variant dark/);
    expect(css).toMatch(/\.dark\s*\{/);
  });

  it("paints the shell from static CSS instead of merchant config vars", () => {
    expect(shell).not.toMatch(/resolveThemeVars|themeVars|style=/);
    expect(layout).not.toMatch(/resolveThemeVars|themeVars/);
    expect(model).not.toMatch(/resolveThemeVars/);
    expect(model).not.toMatch(legacyVar);
    expect(layout).toMatch(/ADMIN_NAV/);
  });
});
