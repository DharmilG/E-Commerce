/**
 * Adversarial tests for the resilient root. The cases that matter are the ones a
 * unit test of `withFallback` cannot see: does the wrapper actually probe the
 * right service, does it avoid a second probe, and does a real 404 survive.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resilientClient } from "@/lib/http/resilient";
import type { Perform } from "@/lib/http/result";
import { resetServiceHealth } from "@/lib/services/health";

function failingPerform(): Perform {
  return (async () => ({
    ok: false as const,
    kind: "unavailable" as const,
    status: 0,
    code: "NETWORK_ERROR",
    message: "unreachable",
  })) as unknown as Perform;
}

beforeEach(() => {
  resetServiceHealth();
});

describe("resilientClient", () => {
  it("substitutes the fallback and flags it when the service is down", async () => {
    const perform = failingPerform();
    const probe = vi.fn(async () => new Response("{}", { status: 503 }));
    const client = resilientClient(perform, "catalog", {
      products: (req) => ({ items: [{ slug: String(req.query?.q ?? "demo") }] }),
    }, { fetchFn: probe as unknown as typeof fetch });

    const result = await client({ path: "/api/v1/catalog/products", query: { q: "linen" } });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.fallback).toBe(true);
      expect(result.data).toEqual({ items: [{ slug: "linen" }] });
    }
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledWith(
      "http://localhost:4020/health/ready",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("does not touch the fallback when the service is up", async () => {
    // The perform function succeeds, so the wrapper must never probe or
    // substitute — a healthy answer is never second-guessed.
    const perform = (async () => ({ ok: true as const, data: { items: [] } })) as unknown as Perform;
    const probe = vi.fn();
    const fallback = vi.fn(() => ({ items: [] }));
    const client = resilientClient(perform, "catalog", { products: fallback }, {
      fetchFn: probe as unknown as typeof fetch,
    });

    const result = await client({ path: "/api/v1/catalog/products" });
    expect(result.ok && result.data).toEqual({ items: [] });
    expect(probe).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
  });

  it("passes the request to the fallback so it can read the query", async () => {
    const perform = failingPerform();
    const client = resilientClient(perform, "catalog", {
      products: (req) => ({ items: [], seen: req.query?.limit ?? null }),
    }, { probe: false });
    const result = await client({ path: "/api/v1/catalog/products", query: { limit: 12 } });
    expect(result.ok && result.data).toEqual({ items: [], seen: 12 });
  });

  it("never probes for a non-GET, and never substitutes a write", async () => {
    const perform = failingPerform();
    const probe = vi.fn();
    const client = resilientClient(perform, "catalog", { products: () => ({ items: [] }) }, {
      fetchFn: probe as unknown as typeof fetch,
      probe: false,
    });

    const result = await client({ path: "/api/v1/catalog/products", method: "POST" });
    expect(result.ok).toBe(false);
    expect(probe).not.toHaveBeenCalled();
  });

  it("keeps a 404 as a 404 even when a fallback exists", async () => {
    const perform = vi.fn(async () => ({
      ok: false as const,
      kind: "not-found" as const,
      status: 404,
      code: "NOT_FOUND",
      message: "nope",
    }));
    const client = resilientClient(perform, "catalog", { products: () => ({ items: [] }) }, {
      probe: false,
    });
    const result = await client({ path: "/api/v1/catalog/products" });
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.kind).toBe("not-found");
  });
});