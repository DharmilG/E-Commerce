/**
 * An id-named read (cart hydration, compare, wishlist, recently-viewed) is the
 * one place a wrong substitute is worse than an outage: a three-item cart that
 * renders one line looks like data loss, and a demo id that reaches a cart POST
 * prices an item the shopper never added.
 *
 * These tests drive the *real* `catalogFallbacks()` through a dead transport, so
 * the rule is proven where it lives — at the client root — rather than at each
 * call site.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { catalogFallbacks, createCatalogClient } from "@/lib/catalog/client";
import { resilientClient } from "@/lib/http/resilient";
import type { Perform } from "@/lib/http/result";
import { resetServiceHealth } from "@/lib/services/health";

beforeEach(() => {
  resetServiceHealth();
});

function deadPerform(): Perform {
  return (async () => ({
    ok: false as const,
    kind: "unavailable" as const,
    status: 0,
    code: "NETWORK_ERROR",
    message: "unreachable",
  })) as unknown as Perform;
}

function offline() {
  return createCatalogClient(
    resilientClient(deadPerform(), "catalog", catalogFallbacks(), { probe: false }),
  );
}

describe("id-named catalog reads during an outage", () => {
  it("serves the showcase rows when it carries every requested id", async () => {
    const page = await offline().listProducts({
      ids: ["demo-linen-shirt", "demo-chino"],
      limit: 10,
    });
    expect(page.ok).toBe(true);
    // The flag is what tells the caller this data is a substitute.
    expect(page.ok && page.fallback).toBe(true);
    if (!page.ok) return;
    expect(page.data.items.map((item) => item.slug)).toEqual(["linen-shirt", "chino"]);
  });

  it("declines the fallback when any requested id is not in the showcase", async () => {
    // One real cart id among demo ones: returning the demo rows would drop the
    // real line, so the caller must see the outage instead.
    const page = await offline().listProducts({
      ids: ["demo-linen-shirt", "a-real-uuid"],
      limit: 10,
    });
    expect(page.ok).toBe(false);
    if (page.ok) return;
    expect(page.kind).toBe("unavailable");
  });

  it("declines the fallback when every requested id is real", async () => {
    const page = await offline().listProducts({
      ids: ["a-real-uuid", "another-real-uuid"],
      limit: 10,
    });
    expect(page.ok).toBe(false);
  });

  it("still answers a browsing read with no ids", async () => {
    const page = await offline().listProducts({ limit: 10 });
    expect(page.ok).toBe(true);
    if (!page.ok) return;
    expect(page.fallback).toBe(true);
    expect(page.data.items.map((item) => item.slug)).toEqual([
      "linen-shirt",
      "merino-crew",
      "denim-jacket",
      "chino",
      "runner",
      "loafer",
      "chelsea-boot",
    ]);
  });

  it("still answers a search read with q and no ids", async () => {
    const page = await offline().listProducts({ q: "linen" });
    expect(page.ok).toBe(true);
    if (!page.ok) return;
    expect(page.data.items.map((item) => item.slug)).toEqual(["linen-shirt"]);
  });
});