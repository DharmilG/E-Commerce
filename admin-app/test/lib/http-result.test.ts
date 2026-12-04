import { describe, expect, it } from "vitest";
import { z } from "zod";
import { contractMismatch, encodeQuery, failure, kindForStatus, readFailure, readSuccess } from "@/lib/http/result";

describe("http result", () => {
  it("maps statuses once", () => {
    expect(kindForStatus(0)).toBe("unavailable");
    expect(kindForStatus(401)).toBe("unauthorized");
    expect(kindForStatus(403)).toBe("forbidden");
    expect(kindForStatus(404)).toBe("not-found");
    expect(kindForStatus(502)).toBe("upstream");
    expect(kindForStatus(503)).toBe("unavailable");
    expect(kindForStatus(400)).toBe("invalid");
  });

  it("treats a schema mismatch as upstream", () => {
    expect(contractMismatch(200, "bad body").kind).toBe("upstream");
  });

  it("reads success and failure envelopes", async () => {
    const ok = await readSuccess(new Response(JSON.stringify({ n: 2 })), z.object({ n: z.number() }));
    expect(ok).toEqual({ ok: true, data: { n: 2 } });
    const bad = await readSuccess(new Response("{}"), z.object({ n: z.number() }));
    expect(bad.ok).toBe(false);
    const err = await readFailure(new Response(JSON.stringify({ error: { code: "X", message: "No" } }), { status: 403 }));
    expect(err).toMatchObject({ kind: "forbidden", code: "X", message: "No" });
  });

  it("encodes queries without empty values", () => {
    expect(encodeQuery({ a: 1, b: "", c: null })).toBe("?a=1");
    expect(failure(0, "NETWORK_ERROR", "down").kind).toBe("unavailable");
  });
});
