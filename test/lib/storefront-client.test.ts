import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { callStorefront } from "@/lib/storefront/client";

describe("storefront client", () => {
  it("forwards only auth cookies and validates the body", async () => {
    const mock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const result = await callStorefront({
      path: "/api/admin/config/theme",
      method: "PUT",
      cookieHeader: "sf_at=a; tracking=1",
      body: { brandName: "Shop" },
      schema: z.object({ ok: z.boolean() }),
      fetchFn: mock as unknown as typeof fetch,
    });
    expect(result.result).toEqual({ ok: true, data: { ok: true } });
    const [, init] = mock.mock.calls[0];
    expect((init.headers as Record<string, string>).cookie).toBe("sf_at=a; tracking=1");
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
  });

  it("returns a typed failure on a bad status", async () => {
    const mock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ error: { code: "FORBIDDEN", message: "No" } }), { status: 403 }));
    const result = await callStorefront({
      path: "/api/admin/badges",
      fetchFn: mock as unknown as typeof fetch,
    });
    expect(result.result).toMatchObject({ ok: false, kind: "forbidden", code: "FORBIDDEN" });
  });
});
