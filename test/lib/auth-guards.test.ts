import { describe, expect, it } from "vitest";
import { hasAdminRole } from "@/lib/auth/roles";
import { safeNextPath } from "@/lib/auth/next";
import { authCookieHeader, authSetCookies } from "@/lib/storefront/cookies";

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
});
