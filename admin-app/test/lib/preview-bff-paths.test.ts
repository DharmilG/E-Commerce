import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  allowsExplicitUpstream,
  allowsMethod,
  resolveAdminRoute,
  PREVIEW_TOKEN_PATH,
  upstreamPathFor,
} from "@/lib/storefront/allowlist";
import { previewTokenSchema, schemaForKind } from "@/lib/storefront/schemas";

const root = process.cwd();
const source = (relative: string) => readFileSync(join(root, ...relative.split("/")), "utf8");
const island = source("app/(admin)/_components/PreviewSurface.tsx");
const browser = source("lib/http/browser.ts");

describe("preview token BFF path", () => {
  it("resolves only the allowlisted guarded GET to the storefront token route", () => {
    expect(PREVIEW_TOKEN_PATH).toBe("/api/admin/preview/token");
    const route = resolveAdminRoute(PREVIEW_TOKEN_PATH);
    expect(route?.kind).toBe("preview-token");
    expect(route !== null && allowsMethod(route, "GET")).toBe(true);
    expect(route !== null && allowsMethod(route, "POST")).toBe(false);
    expect(upstreamPathFor("preview-token", "GET")).toBe(PREVIEW_TOKEN_PATH);
    expect(allowsExplicitUpstream(PREVIEW_TOKEN_PATH, "GET")).toBe(true);
    expect(allowsExplicitUpstream(PREVIEW_TOKEN_PATH, "PUT")).toBe(false);
    expect(resolveAdminRoute("/api/admin/preview/secret")).toBeNull();
  });

  it("validates the minted envelope instead of trusting the upstream body", () => {
    expect(schemaForKind("preview-token", "GET")).toBe(previewTokenSchema);
  });
});

describe("browser boundary", () => {
  it("mints the token through this origin only and never reads auth cookies", () => {
    expect(island).toMatch(/TOKEN_PATH/);
    expect(island).not.toMatch(/STOREFRONT_ORIGIN|sf_at|sf_rt|Authorization|https?:\/\//);
    expect(island).not.toMatch(/cms-svc|preview-token\?expiresIn=[^$]/);
  });

  it("keeps the browser transport on same-origin relative paths", () => {
    expect(browser).toMatch(/credentials:\s*"same-origin"/);
    expect(browser).not.toMatch(/sf_at|sf_rt|Authorization|https?:\/\//);
    expect(browser).not.toMatch(/callStorefront|STOREFRONT_ORIGIN/);
  });
});
