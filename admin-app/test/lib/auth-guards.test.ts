import { describe, expect, it } from "vitest";
import { hasAdminRole } from "@/lib/auth/roles";
import { safeNextPath } from "@/lib/auth/next";
import { authCookieHeader, authSetCookies, isSecureProxyRequest } from "@/lib/storefront/cookies";

describe("auth guards", () => {
  it("recognises the admin role variants only", () => {
    expect(hasAdminRole(["admin"])).toBe(true);
    expect(hasAdminRole(["ROLE_ADMIN"])).toBe(true);
    expect(hasAdminRole(["customer"])).toBe(false);
    expect(hasAdminRole([])).toBe(false);
  });

  it("accepts only local next paths", () => {
    expect(safeNextPath("/orders?tab=all")).toBe("/orders?tab=all");
    expect(safeNextPath("https://evil.test")).toBe("/");
    expect(safeNextPath("//evil.test")).toBe("/");
    expect(safeNextPath("/\\evil.test")).toBe("/");
  });

  it("detects the TLS edge from X-Forwarded-Proto", () => {
    const request = (url: string, headers: Record<string, string>) =>
      ({ url, headers: { get: (name: string) => headers[name] ?? null } });
    expect(isSecureProxyRequest(request("http://admin.test/api", { "x-forwarded-proto": "https" }))).toBe(true);
    expect(isSecureProxyRequest(request("http://admin.test/api", {}))).toBe(false);
    expect(isSecureProxyRequest(request("https://admin.test/api", {}))).toBe(true);
  });

  it("forwards only the two auth cookies", () => {
    const header = authCookieHeader([
      { name: "sf_at", value: "a" },
      { name: "sf_rt", value: "r" },
      { name: "tracking", value: "t" },
      { name: "sf_at", value: "" },
    ]);
    expect(header).toBe("sf_at=a; sf_rt=r");
    expect(authSetCookies(["sf_at=x; HttpOnly; Domain=storefront.test", "tracking=1", "sf_rt=y; Path=/api/auth"])).toEqual([
      "sf_at=x; HttpOnly",
      "sf_rt=y; Path=/api/auth",
    ]);
  });

  it("promotes copied cookies to SameSite=None; Secure behind the cross-origin edge", () => {
    const fromStorefront = ["sf_at=x; HttpOnly; SameSite=Lax; Path=/", "sf_rt=y; HttpOnly; Path=/api/auth"];
    const promoted = authSetCookies(fromStorefront, { crossOrigin: true });
    expect(promoted).toHaveLength(2);
    for (const header of promoted) {
      expect(header).toMatch(/;\s*SameSite=None\b/i);
      expect(header).toMatch(/;\s*Secure\b/i);
      expect(header).not.toContain("Domain=");
    }
    expect(promoted[0]).not.toContain("SameSite=Lax");
    expect(authSetCookies(fromStorefront, { crossOrigin: false })[0]).toContain("SameSite=Lax");
  });
});
