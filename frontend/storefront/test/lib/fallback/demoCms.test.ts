/**
 * The demo CMS documents must be contract-valid, because they travel the same
 * parse path as a live document: `createCmsClient` validates every substitution
 * through the same `@ecom/contracts` schemas it validates a real response with.
 *
 * These tests exist so a contracts upgrade that changes a shape fails here,
 * in CI, instead of blanking the home page during the next outage.
 */
import { describe, expect, it } from "vitest";
import {
  blogListResponseSchema,
  blogSchema,
  footerResponseSchema,
  pageSchema,
  sectionListEnvelopeSchema,
  sectionSchema,
} from "@ecom/contracts";
import {
  DEMO_BLOGS,
  DEMO_FOOTER,
  DEMO_HOME_SECTIONS,
  DEMO_PAGES,
  demoBlog,
  demoPage,
} from "@/lib/fallback/demoCms";

describe("demo CMS content", () => {
  it("home sections parse through the real section schema", () => {
    const envelope = sectionListEnvelopeSchema.safeParse({
      sections: DEMO_HOME_SECTIONS,
      version: 0,
      state: "published",
    });
    expect(envelope.success).toBe(true);
    if (!envelope.success) return;
    for (const section of envelope.data.sections) {
      const parsed = sectionSchema.safeParse(section);
      expect(parsed.success, JSON.stringify(parsed.success ? "" : parsed.error.issues)).toBe(true);
    }
  });

  it("covers the section families the resolver renders, in order", () => {
    expect(DEMO_HOME_SECTIONS.map((section) => section.type)).toEqual([
      "hero",
      "featured_products",
      "category_showcase",
      "blog_teaser",
    ]);
  });

  it("home hero slides and featured products point at committed media", () => {
    const hero = DEMO_HOME_SECTIONS[0];
    const slides = (hero.content as { slides: Array<{ image: string; ctas: Array<{ link: string }> }> }).slides;
    expect(slides.length).toBeGreaterThan(0);
    for (const slide of slides) {
      expect(slide.image.startsWith("/media/seed/")).toBe(true);
      for (const cta of slide.ctas) expect(cta.link.startsWith("/")).toBe(true);
    }
    const featured = DEMO_HOME_SECTIONS[1];
    // "newest" rather than manual ids: `productIds` is UUID-validated and the
    // demo rows carry `demo-<slug>` ids, so a manual list cannot validate.
    expect((featured.content as { source: string }).source).toBe("newest");
  });

  it("every blog post parses, and the list envelope does too", () => {
    for (const blog of DEMO_BLOGS) {
      const parsed = blogSchema.safeParse(blog);
      expect(parsed.success, JSON.stringify(parsed.success ? "" : parsed.error.issues)).toBe(true);
    }
    const list = blogListResponseSchema.safeParse({ data: DEMO_BLOGS, nextCursor: null });
    expect(list.success).toBe(true);
  });

  it("every page parses, with the block types the renderer supports", () => {
    for (const page of DEMO_PAGES) {
      const parsed = pageSchema.safeParse(page);
      expect(parsed.success, JSON.stringify(parsed.success ? "" : parsed.error.issues)).toBe(true);
    }
    const types = new Set(DEMO_PAGES.flatMap((page) => page.blocks.map((block) => block.type)));
    // rich_text, image, cta, faq are the pageBlockSchema union.
    expect([...types].sort()).toEqual(["cta", "faq", "image", "rich_text"]);
  });

  it("the footer parses and carries the same faces as the seeded document", () => {
    const parsed = footerResponseSchema.safeParse({
      footer: DEMO_FOOTER,
      version: 0,
      configured: true,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.footer.columns?.length).toBe(4);
      expect(parsed.data.footer.paymentIcons?.length).toBe(6);
      expect(parsed.data.footer.wordmark).toBe("Next.7");
    }
  });

  it("demo lookups resolve their own slugs and nothing else", () => {
    expect(demoPage("about")?.slug).toBe("about");
    expect(demoPage("privacy")?.slug).toBe("privacy");
    expect(demoPage("terms")?.slug).toBe("terms");
    expect(demoPage("about-us")).toBeNull();
    expect(demoBlog("linen-does-summer")?.title).toBe("Linen does summer");
    expect(demoBlog("no-such-post")).toBeNull();
  });

  it("carries no copy that reveals it is a substitute", () => {
    // The requirement is a silent fallback: a shopper browsing the offline
    // storefront must never be told the content they are reading is a
    // placeholder. Only the *rendered* text counts — ids like "demo-hero" and
    // keys like "pdp-fallback-trust" are never painted.
    const rendered: string[] = [];
    for (const section of DEMO_HOME_SECTIONS) {
      const content = section.content as Record<string, unknown>;
      renderText(content, rendered);
    }
    for (const blog of DEMO_BLOGS) {
      renderText(blog as unknown as Record<string, unknown>, rendered);
    }
    for (const page of DEMO_PAGES) {
      renderText(page as unknown as Record<string, unknown>, rendered);
    }
    renderText(DEMO_FOOTER as unknown as Record<string, unknown>, rendered);
    expect(rendered.length).toBeGreaterThan(20);

    const blob = rendered.join(" ").toLowerCase();
    for (const word of ["offline", "demo", "placeholder", "unavailable", "temporarily", "fallback", "not configured", "could not be reached"]) {
      expect(blob.includes(word), `must not mention "${word}"`).toBe(false);
    }
  });
});

/** Every string that reaches the DOM, except ids, keys, slugs and hrefs. */
function renderText(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    // Ids, keys, slugs and links are internal or structural, never copy.
    const internal = /^(demo-|https?:\/|\/|pdp-|[0-9a-f]{8}-[0-9a-f]{4}-)/i.test(value);
    if (!internal && value.trim().length > 0) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) renderText(item, out);
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      if (key === "id" || key === "key" || key === "slug" || key === "pageKey") continue;
      renderText(child, out);
    }
  }
}