import { describe, expect, it } from "vitest";
import { isRecord, isSameOrigin } from "@/lib/bff/respond";

describe("BFF request helpers", () => {
  it("accepts same-origin or non-browser writes and rejects foreign origins", () => {
    const same = new Request("http://admin.test/api/admin/sections", {
      method: "POST",
      headers: { origin: "http://admin.test" },
    });
    const foreign = new Request("http://admin.test/api/admin/sections", {
      method: "POST",
      headers: { origin: "https://evil.test" },
    });
    const noOrigin = new Request("http://admin.test/api/admin/sections", { method: "POST" });
    expect(isSameOrigin(same)).toBe(true);
    expect(isSameOrigin(noOrigin)).toBe(true);
    expect(isSameOrigin(foreign)).toBe(false);
  });

  it("requires an object body for writes", () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord([1])).toBe(false);
    expect(isRecord(null)).toBe(false);
  });
});
