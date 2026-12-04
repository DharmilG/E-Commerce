import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  allowsExplicitUpstream,
  resolveAdminRoute,
  THEME_READ_PATH,
  THEME_WRITE_PATH,
  upstreamPathFor,
} from "@/lib/storefront/allowlist";

const root = process.cwd();
const proxy = readFileSync(join(root, "app", "api", "admin", "[...path]", "route.ts"), "utf8");
const browser = readFileSync(join(root, "lib", "http", "browser.ts"), "utf8");
const studio = readFileSync(join(root, "app", "(admin)", "theme", "_components", "ThemeStudio.tsx"), "utf8");

describe("theme BFF paths", () => {
  it("maps theme reads to the public versioned config endpoint", () => {
    expect(THEME_READ_PATH).toBe("/api/config/storefront");
    expect(upstreamPathFor("config-theme", "GET")).toBe(THEME_READ_PATH);
    expect(upstreamPathFor("config", "GET")).toBe(THEME_READ_PATH);
    expect(allowsExplicitUpstream(THEME_READ_PATH, "GET")).toBe(true);
    expect(allowsExplicitUpstream(THEME_READ_PATH, "PUT")).toBe(false);
  });

  it("maps theme writes to the guarded CMS admin settings endpoint", () => {
    expect(THEME_WRITE_PATH).toBe("/api/v1/cms/admin/settings/global");
    expect(upstreamPathFor("config-theme", "PUT")).toBe(THEME_WRITE_PATH);
    expect(allowsExplicitUpstream(THEME_WRITE_PATH, "PUT")).toBe(true);
    expect(allowsExplicitUpstream(THEME_WRITE_PATH, "GET")).toBe(false);
  });

  it("leaves other allowlisted screens on their own admin-bff paths", () => {
    expect(upstreamPathFor("config-footer", "PUT")).toBeNull();
    expect(upstreamPathFor("orders", "GET")).toBeNull();
    expect(resolveAdminRoute("/api/admin/secret")).toBeNull();
  });

  it("forwards only the two HttpOnly cookies through the storefront client", () => {
    expect(proxy).toMatch(/authCookieHeader/);
    expect(proxy).toMatch(/callStorefront/);
    expect(proxy).toMatch(/upstreamPathFor/);
    expect(browser).not.toMatch(/sf_at|sf_rt|Authorization|https?:\/\//);
    expect(studio).toMatch(/\/api\/admin\/config\/theme/);
    expect(studio).not.toMatch(/v1\/cms|STOREFRONT_ORIGIN|callStorefront/);
  });
});
