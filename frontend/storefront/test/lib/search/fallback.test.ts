/**
 * Search is the one read a shopper types into while they browse, so an outage
 * must not turn the suggestion box into a dead control: while search-svc is
 * down it answers from the demo catalogue, filtered by the shopper's own query.
 *
 * Trending is deliberately not covered — it is a popularity statistic, and a
 * demo one would be a fabricated number rather than a substitute.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createSearchClient, searchSuggestFallback } from "@/lib/search/client";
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

/** The real client fallback, driven through a dead transport. */
function offline() {
  return createSearchClient(
    resilientClient(deadPerform(), "search", { suggest: searchSuggestFallback }, { probe: false }),
  );
}

describe("search during an outage", () => {
  it("answers a query from the demo catalogue and flags it a fallback", async () => {
    const result = await offline().suggest("linen", 8);
    expect(result.ok).toBe(true);
    // The flag is the whole contract: the box is answering, not guessing.
    expect(result.ok && result.fallback).toBe(true);
    if (!result.ok) return;
    expect(result.data.products.map((product) => product.name)).toContain("Everyday Linen Shirt");
    expect(result.data.query).toBe("linen");
  });

  it("matches on a partial word, not only a prefix", async () => {
    const result = await offline().suggest("boot", 8);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.products.map((product) => product.slug)).toContain("chelsea-boot");
  });

  it("answers a category query from the demo categories", async () => {
    const result = await offline().suggest("shoes", 8);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.categories.map((category) => category.slug)).toContain("shoes");
  });

  it("declines a one-character query rather than matching everything", async () => {
    const result = await offline().suggest("a", 8);
    expect(result.ok).toBe(false);
  });

  it("still returns an empty result for a query nothing matches", async () => {
    const result = await offline().suggest("zzzz", 8);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.products).toEqual([]);
    expect(result.data.categories).toEqual([]);
    expect(result.data.blogs).toEqual([]);
  });
});