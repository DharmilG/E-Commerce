import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AUTH_LIMITS, DEFAULT_AUTH_SETTINGS } from "@/lib/auth/settings";
import { resolveAuthSettings } from "@/lib/auth/resolveSettings";
import { authCssVars } from "@/lib/auth/cssVars";

describe("auth page width contract", () => {
  it("resolves a clamped --auth-page-width from one resolver default", () => {
    expect(AUTH_LIMITS.pageWidth).toEqual({ min: 800, max: 1440 });
    expect(DEFAULT_AUTH_SETTINGS.signin.layout.pageWidth).toBe(1120);
    const style = resolveAuthSettings({ settings: undefined, global: null }).signin;
    expect(authCssVars(style)["--auth-page-width"]).toBe("1120px");

    const clamped = resolveAuthSettings({
      settings: { shared: { layout: { pageWidth: 9999 } } },
      global: null,
    }).signin;
    expect(authCssVars(clamped)["--auth-page-width"]).toBe("1440px");
  });

  it("keeps the split geometry token-driven in CSS", () => {
    const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");
    expect(css).toMatch(/\.sf-auth\[data-mode="split"\][^{]*\{[^}]*max-width:\s*var\(--auth-page-width, 1120px\)/);
    expect(css).toMatch(/\.sf-auth__panel-wrap\s*\{[^}]*display:\s*flex/);
    expect(css).toMatch(/\.sf-auth__panel\s*\{[^}]*flex:\s*1 1 auto/);
    expect(css).toMatch(/\.sf-auth__split \.sf-auth__card\s*\{[^}]*width:\s*min\(100%, var\(--auth-form-width, 400px\)\)/);
    expect(css).toMatch(/data-mobile="stacked"[^{]*\{[^}]*min-height:\s*320px/s);
  });
});
