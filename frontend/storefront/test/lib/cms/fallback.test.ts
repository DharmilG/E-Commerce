/**
 * The CMS client root substitutes committed demo content for an outage read,
 * and only for an outage read.
 *
 * These tests drive the real `createCmsClient` with a fetch that fails, so the
 * cases that matter are the ones a unit test of the demo data cannot see: the
 * 404-vs-outage distinction (I-02), the preview refusal (an admin reading a
 * draft must never be shown a demo), and the endpoints that keep their own
 * cascade instead of substituting.
 */
import { describe, expect, it, vi } from "vitest";
import { createCmsClient, cmsFound, cmsMissing } from "@/lib/cms/client";
import { DEMO_BLOGS, DEMO_FOOTER, DEMO_HOME_SECTIONS, DEMO_PAGES } from "@/lib/fallback/demoCms";

/** A service that cannot be reached: the outage every substitution covers. */
function deadFetch(): typeof fetch {
  return vi.fn(async () => {
    throw new Error("unreachable");
  }) as unknown as typeof fetch;
}

function client(previewToken?: string) {
  return createCmsClient({
    baseUrl: "http://cms.test",
    fetchFn: deadFetch(),
    ...(previewToken ? { previewToken } : {}),
  });
}

describe("cms client fallback", () => {
  it("serves the demo home sections for the home page key", async () => {
    const read = await client().getSections("homepage");
    expect(read.data).not.toBeNull();
    expect(read.data?.sections.map((section) => section.key)).toEqual(
      DEMO_HOME_SECTIONS.map((section) => section.key),
    );
    expect(read.code).toBeNull();
  });

  it("does not substitute home content for a PDP page key", async () => {
    // The PDP route builds the product's own fallback sections from the catalog
    // row; home content on a product page would be a different page.
    const read = await client().getSections("pdp-demo-linen-shirt");
    expect(read.data).toBeNull();
    expect(read.code).toBe("NETWORK_ERROR");
  });

  it("serves the demo footer", async () => {
    const read = await client().getFooter();
    expect(read.data?.footer.wordmark).toBe(DEMO_FOOTER.wordmark);
    expect(read.data?.footer.columns?.length).toBe(DEMO_FOOTER.columns.length);
  });

  it("serves the demo journal", async () => {
    const read = await client().listBlogs({ limit: 24 });
    expect(read.data?.data.map((blog) => blog.slug)).toEqual(
      DEMO_BLOGS.map((blog) => blog.slug),
    );
  });

  it("serves a demo post for its own slug and a 404 for any other", async () => {
    const hit = await client().getBlog("linen-does-summer");
    expect(hit.data?.title).toBe("Linen does summer");
    const miss = await client().getBlog("some-other-post");
    expect(miss.data).toBeNull();
    expect(miss.status).toBe(404);
  });

  it("serves a demo page for its own slug and a 404 for any other", async () => {
    for (const page of DEMO_PAGES) {
      const read = await client().getPage(page.slug);
      expect(read.data?.slug).toBe(page.slug);
    }
    const miss = await client().getPage("careers");
    expect(miss.data).toBeNull();
    expect(miss.status).toBe(404);
  });

  it("keeps a genuine 404 a 404 even when a demo exists for that slug", async () => {
    const fetchFn = vi.fn(async () => new Response("nope", { status: 404 })) as unknown as typeof fetch;
    const read = await createCmsClient({ baseUrl: "http://cms.test", fetchFn }).getPage("about");
    expect(read.data).toBeNull();
    expect(read.status).toBe(404);
    expect(read.code).toBeNull();
  });

  it("never substitutes a preview read", async () => {
    const cms = client("preview-token");
    const [sections, footer, page] = await Promise.all([
      cms.getSections("homepage"),
      cms.getFooter(),
      cms.getPage("about"),
    ]);
    // An admin looking at a draft must be told the service is down, not shown
    // the demo document and left believing a draft is published.
    expect(sections.data).toBeNull();
    expect(footer.data).toBeNull();
    expect(page.data).toBeNull();
  });

  it("leaves theme and navigation to their own cascades", async () => {
    const [theme, nav] = await Promise.all([
      client().getGlobalSettings(),
      client().getNavigation(),
    ]);
    // DEFAULT_THEME and DEMO_NAV_INPUT already own these; a second demo layer
    // would be two places to keep in sync.
    expect(theme.data).toBeNull();
    expect(nav.data).toBeNull();
  });

  it("substitutes on a 5xx but not on a 400 of our own making", async () => {
    const failing = vi.fn(async () => new Response("boom", { status: 503 })) as unknown as typeof fetch;
    const read = await createCmsClient({ baseUrl: "http://cms.test", fetchFn: failing }).getFooter();
    expect(read.data?.footer.wordmark).toBe(DEMO_FOOTER.wordmark);

    // A bad page key is refused before any request, so it stays a 400.
    const bad = await client().getSections("Not_A_Valid_Key");
    expect(bad.status).toBe(400);
    expect(bad.code).toBe("INVALID_KEY");
  });

  it("propagates a contract mismatch as a mismatch, not as a demo", async () => {
    const wrong = vi.fn(async () => new Response(JSON.stringify({ nope: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch;
    const read = await createCmsClient({ baseUrl: "http://cms.test", fetchFn: wrong }).getFooter();
    expect(read.data).toBeNull();
    expect(read.code).toBe("CONTRACT_MISMATCH");
  });

  it("keeps cmsMissing/cmsFound as the envelope every caller already reads", () => {
    expect(cmsMissing(404, "NOT_FOUND").code).toBe("NOT_FOUND");
    expect(cmsFound({ a: 1 }).status).toBe(200);
  });
});