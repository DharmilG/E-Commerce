import { describe, expect, it } from "vitest";
import { isCsrfSafe, isRecord, isSameOrigin } from "@/lib/bff/respond";

function mutation(extra: Record<string, string> = {}): Request {
  return new Request("http://admin.test/api/admin/sections", {
    method: "POST",
    headers: { ...extra },
  });
}

describe("BFF request helpers", () => {
  it("accepts same-origin or non-browser writes and rejects foreign origins", () => {
    expect(isSameOrigin(mutation({ origin: "http://admin.test" }))).toBe(true);
    expect(isSameOrigin(mutation())).toBe(true);
    expect(isSameOrigin(mutation({ origin: "https://evil.test" }))).toBe(false);
  });

  it("rejects cross-site and same-site-but-cross-origin fetches", () => {
    expect(isCsrfSafe(mutation({ "sec-fetch-site": "same-origin", origin: "http://admin.test" }))).toBe(true);
    expect(isCsrfSafe(mutation({ "sec-fetch-site": "none" }))).toBe(true);
    expect(isCsrfSafe(mutation({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isCsrfSafe(mutation({ "sec-fetch-site": "same-site" }))).toBe(false);
    // A forged Origin cannot override the browser's own fetch-site statement.
    expect(isCsrfSafe(mutation({ "sec-fetch-site": "cross-site", origin: "http://admin.test" }))).toBe(false);
  });

  it("requires an object body for writes", () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord([1])).toBe(false);
    expect(isRecord(null)).toBe(false);
  });
});
