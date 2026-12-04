import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as suggestGET } from "@/app/api/search/suggest/route";

function stubFetch(status: number, body: unknown) {
  const fetchFn = vi.fn(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
  vi.stubGlobal("fetch", fetchFn);
  return fetchFn;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/search/suggest", () => {
  it("returns empty suggestions for short query (< 2 chars)", async () => {
    vi.stubEnv("SEARCH_SVC_URL", "http://search.test");
    const fetchFn = stubFetch(200, {});

    const req = new NextRequest("http://localhost/api/search/suggest?q=a");
    const res = await suggestGET(req);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.products).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("forwards query and limit to search-svc", async () => {
    vi.stubEnv("SEARCH_SVC_URL", "http://search.test");
    const fetchFn = stubFetch(200, {
      query: "linen",
      categories: [],
      products: [
        {
          id: "p1",
          slug: "linen-shirt",
          name: "Linen Shirt",
          price: 48,
          effectivePrice: 48,
        },
      ],
      blogs: [],
    });

    const req = new NextRequest("http://localhost/api/search/suggest?q=linen&limit=5");
    const res = await suggestGET(req);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.products).toHaveLength(1);
    expect(body.products[0].slug).toBe("linen-shirt");
    expect(fetchFn).toHaveBeenCalled();
  });

  it("answers from the demo catalogue when search-svc is unavailable", async () => {
    // sf-116: this used to return 503. A shopper typing in the search box is
    // exactly the person who should not meet a dead control, so a 5xx (or a
    // network failure) now substitutes the offline suggestions instead. Only a
    // query too short to mean anything still short-circuits.
    vi.stubEnv("SEARCH_SVC_URL", "http://search.test");
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("unreachable");
    }) as unknown as typeof fetch);

    const req = new NextRequest("http://localhost/api/search/suggest?q=linen");
    const res = await suggestGET(req);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.products.map((p: { slug: string }) => p.slug)).toContain("linen-shirt");
    expect(body.query).toBe("linen");
  });

  it("still forwards a live answer untouched", async () => {
    // The substitution must not touch a healthy response: the flag is on the
    // result, not in the body, so a live read is indistinguishable to the UI.
    vi.stubEnv("SEARCH_SVC_URL", "http://search.test");
    stubFetch(200, {
      query: "linen",
      categories: [],
      products: [{ id: "p1", slug: "linen-shirt", name: "Linen Shirt", price: 48, effectivePrice: 48 }],
      blogs: [],
    });

    const req = new NextRequest("http://localhost/api/search/suggest?q=linen&limit=5");
    const res = await suggestGET(req);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.products).toHaveLength(1);
  });
});
