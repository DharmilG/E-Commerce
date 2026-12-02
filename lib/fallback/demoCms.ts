/**
 * Demo CMS content — sf-116.
 *
 * What the storefront renders while cms-svc is down: the home layout, the
 * journal, the three CMS pages and the footer, all drawn from committed assets
 * under `public/media/seed/` and from the same demo product ids
 * `lib/fallback/demoCatalog.ts` serves.
 *
 * Deliberately silent. There is no banner, no chip and no copy that says the
 * content is a placeholder: a dead content service is an operations fact, not a
 * shopper problem, and the page is fully browsable either way.
 *
 * Every object here is shaped to the `@ecom/contracts` schemas the client
 * already validates through (`sectionSchema`, `blogSchema`, `pageSchema`,
 * `footerResponseSchema`), so the substitute travels the same parse path as a
 * live document — `test/lib/fallback/demoCms.test.ts` asserts exactly that, and
 * a contracts upgrade that breaks one of these shapes fails there rather than
 * in a browser.
 */

import type { Blog, Page, Section } from "@ecom/contracts";

export const HOME_PAGE_KEY = "homepage";

const DEMO_FOOTER_PAYMENT_ICONS = [
  "visa",
  "mastercard",
  "paypal",
  "applepay",
  "gpay",
  "upi",
] as const;

/**
 * The offline home page. A hero, the demo rows, the two demo categories and the
 * journal teaser, so the page reads as a storefront rather than a placeholder.
 */
export const DEMO_HOME_SECTIONS: readonly Section[] = [
  {
    key: "demo-hero",
    pageKey: HOME_PAGE_KEY,
    type: "hero",
    sortOrder: 0,
    isActive: true,
    content: {
      slides: [
        {
          id: "demo-slide-1",
          eyebrow: "New season",
          headline: "Clothes that keep their promise past summer",
          subcopy: "Linen, merino and honest denim — checked by hand, worn before sold.",
          image: "/media/seed/hero/slide-1.png",
          imageAlt: "Folded linen shirts on a workshop bench",
          ctas: [
            { id: "demo-hero-cta-1", text: "Shop the catalogue", link: "/products" },
            { id: "demo-hero-cta-2", text: "Read the Journal", link: "/blog" },
          ],
        },
        {
          id: "demo-slide-2",
          eyebrow: "Made to last",
          headline: "Considered essentials for clothes, home and tech",
          subcopy: "Fewer pieces, chosen properly, shipped worldwide.",
          image: "/media/seed/hero/slide-2.png",
          imageAlt: "A styled flat-lay of considered essentials",
          ctas: [
            { id: "demo-hero-cta-3", text: "Browse all products", link: "/products" },
          ],
        },
      ],
    },
  },
  {
    key: "demo-featured",
    pageKey: HOME_PAGE_KEY,
    type: "featured_products",
    sortOrder: 1,
    isActive: true,
    content: {
      title: "New this week",
      // "newest", never manual ids: `productIds` must be UUIDs to satisfy
      // `featuredProductsContentSchema`, and the demo rows carry
      // `demo-<slug>` ids. `newest` asks catalog for the latest rows, which the
      // catalogue fallback answers with the showcase in this same order.
      source: "newest",
    },
  },
  {
    key: "demo-categories",
    pageKey: HOME_PAGE_KEY,
    type: "category_showcase",
    sortOrder: 2,
    isActive: true,
    content: {
      title: "Shop by category",
      // No `categoryIds`: that field is UUID-validated, and the demo categories
      // carry `demo-cat-*` ids. Omitted means "every active category", which is
      // the two the showcase ships.
    },
  },
  {
    key: "demo-journal",
    pageKey: HOME_PAGE_KEY,
    type: "blog_teaser",
    sortOrder: 3,
    isActive: true,
    content: {
      title: "From the Journal",
      count: 2,
    },
  },
] as Section[];

/** The offline journal. Same copy as the seeded posts, minus the stored ids. */
export const DEMO_BLOGS: readonly Blog[] = [
  {
    id: "demo-blog-linen",
    slug: "linen-does-summer",
    title: "Linen does summer",
    coverUrl: "/media/seed/hero/slide-1.png",
    excerpt:
      "Why a linen shirt is the one piece we re-cut every year, and how it behaves after a hundred washes.",
    categoryId: "demo-blog",
    author: "Next.7 Studio",
    status: "published",
    publishedAt: "2026-09-02T09:00:00.000Z",
    content: [
      { type: "heading", id: "b1-h", text: "The case for one shirt, properly cut", level: 2 },
      {
        type: "paragraph",
        id: "b1-p1",
        text: "Linen is the rare fibre that gets better the more you fight it. It wrinkles, it softens, it takes a crease along the elbow where you actually bend your arm. We cut it wide through the body because a linen shirt that fits like a dress shirt is just a dress shirt that wrinkles more.",
      },
      {
        type: "quote",
        id: "b1-q",
        quote: "We wore every sample for a fortnight before we cut the production run.",
        cite: "Next.7 Studio",
      },
      {
        type: "paragraph",
        id: "b1-p2",
        text: "Wash it warm, dry it flat, iron it damp if you must. A shirt that survives three summers of that is cheaper than three shirts that do not.",
      },
    ],
    seo: {
      title: "Linen does summer | Next.7",
      description: "Why we re-cut the same linen shirt every year.",
    },
  },
  {
    id: "demo-blog-winter",
    slug: "fourteen-pieces-one-winter",
    title: "Fourteen pieces, one winter",
    coverUrl: "/media/seed/hero/slide-2.png",
    excerpt:
      "The whole winter wardrobe fits in one drawer, if the drawer is honest about what you actually wear.",
    categoryId: "demo-blog",
    author: "Next.7 Studio",
    status: "published",
    publishedAt: "2026-10-14T09:00:00.000Z",
    content: [
      { type: "heading", id: "b2-h", text: "What a winter actually needs", level: 2 },
      {
        type: "paragraph",
        id: "b2-p1",
        text: "Fourteen pieces is not a rule, it is a budget. Two coats, three knitwear, two trousers, two shirts, a pair of boots and four pieces of underwear and base layers. Everything else is a decision you make once and then defend all season.",
      },
      {
        type: "image",
        id: "b2-img",
        url: "/media/seed/hero/slide-2.png",
        alt: "A winter wardrobe laid flat",
        caption: "Everything, in one place.",
      },
      {
        type: "paragraph",
        id: "b2-p2",
        text: "The point of counting is not minimalism. It is knowing which piece is doing the work, so that when something breaks you replace the thing, not the wardrobe.",
      },
    ],
    seo: {
      title: "Fourteen pieces, one winter | Next.7",
      description: "The winter wardrobe that fits in one drawer.",
    },
  },
  {
    id: "demo-blog-shirt",
    slug: "who-makes-your-shirt",
    title: "Who makes your shirt",
    coverUrl: "/media/seed/products/linen-shirt.png",
    excerpt:
      "A short, unsentimental account of the workshop, the people in it, and what they do when a seam goes wrong.",
    categoryId: "demo-blog",
    author: "Next.7 Studio",
    status: "published",
    publishedAt: "2026-08-05T09:00:00.000Z",
    content: [
      { type: "heading", id: "b3-h", text: "The room where it happens", level: 2 },
      {
        type: "paragraph",
        id: "b3-p1",
        text: "Fourteen people, two floors, one very loud cutting table. Every shirt passes through the same nine pairs of hands, and any of those fourteen can stop the line if a seam is wrong.",
      },
      {
        type: "paragraph",
        id: "b3-p2",
        text: "We publish the number because it is the only part of the story that is easy to verify. Everything else is a feeling, and feelings are cheaper to write down.",
      },
    ],
  },
] as Blog[];

/** The three CMS-served company pages, as committed documents. */
export const DEMO_PAGES: readonly Page[] = [
  {
    id: "demo-page-about",
    slug: "about",
    title: "About Next.7",
    blocks: [
      {
        type: "rich_text",
        id: "about-b1",
        body: "Next.7 sells considered essentials for clothes, home and tech. We pick a small number of pieces, buy them properly, and keep them in the catalogue until they stop being worth making.",
      },
      {
        type: "image",
        id: "about-b2",
        url: "/media/seed/about-banner.png",
        alt: "The Next.7 studio bench",
        caption: "Everything starts on this bench.",
      },
      {
        type: "cta",
        id: "about-b3",
        title: "Start with the essentials",
        ctas: [
          { id: "about-cta-1", text: "Browse all products", link: "/products" },
          { id: "about-cta-2", text: "Read the Journal", link: "/blog" },
        ],
      },
    ],
    seo: {
      title: "About Next.7",
      description: "Considered essentials for clothes, home and tech.",
    },
  },
  {
    id: "demo-page-privacy",
    slug: "privacy",
    title: "Privacy Policy",
    blocks: [
      {
        type: "rich_text",
        id: "privacy-b1",
        body: "We collect the account details you give us, the orders attached to them, and the anonymous page views we need to keep the catalogue honest. We do not buy data, we do not sell it, and we do not keep anything we have no reason to keep.",
      },
      {
        type: "faq",
        id: "privacy-b2",
        items: [
          {
            question: "What do you collect?",
            answer:
              "The account fields you give us, the order history attached to them, and the anonymous page views needed to keep the catalogue honest. Nothing else.",
          },
          {
            question: "Do you sell it?",
            answer: "No. We never have and we never will.",
          },
          {
            question: "How long do you keep it?",
            answer:
              "Order records for as long as the law requires, and page views in aggregate for 90 days.",
          },
        ],
      },
      {
        type: "cta",
        id: "privacy-b3",
        title: "Questions about your data?",
        ctas: [{ id: "privacy-cta-1", text: "Contact support", link: "/about" }],
      },
    ],
    seo: { title: "Privacy Policy", description: "What we collect, why, and for how long." },
  },
  {
    id: "demo-page-terms",
    slug: "terms",
    title: "Terms of Sale",
    blocks: [
      {
        type: "rich_text",
        id: "terms-b1",
        body: "These terms cover the small print of buying from us: what ships when, what you can send back, and how a refund is worked out. Everything below applies to every order placed on this site.",
      },
      {
        type: "faq",
        id: "terms-b2",
        items: [
          {
            question: "When does an order ship?",
            answer:
              "Within two working days of the order being placed. Anything longer is called out on the product page.",
          },
          {
            question: "Can I return something?",
            answer:
              "Within 30 days, unworn, with the tags on. We pay the return postage when the fault is ours.",
          },
          {
            question: "How is a refund calculated?",
            answer:
              "On the price you actually paid, including any discount that applied at the time. Postage is refunded when the fault is ours.",
          },
        ],
      },
    ],
    seo: { title: "Terms of Sale", description: "Shipping, returns and the rest of the small print." },
  },
] as Page[];

/**
 * The offline footer. Same four columns, legal nav and contact block the seeded
 * document carries, so a CMS outage loses nothing but the admin's latest tweak.
 */
export const DEMO_FOOTER = {
  columns: [
    {
      title: "Shop",
      links: [
        { label: "All products", href: "/products" },
        { label: "Apparel", href: "/products?category=apparel" },
        { label: "Shoes", href: "/products?category=shoes" },
        { label: "Home & Living", href: "/products?category=home-living" },
        { label: "Electronics", href: "/products?category=electronics" },
      ],
    },
    {
      title: "Company",
      links: [
        { label: "About us", href: "/about" },
        { label: "The Journal", href: "/blog" },
        { label: "Careers", href: "/about" },
      ],
    },
    {
      title: "Support",
      links: [
        { label: "Shipping & delivery", href: "/terms" },
        { label: "Returns", href: "/terms" },
        { label: "FAQ", href: "/terms" },
      ],
    },
    {
      title: "Account",
      links: [
        { label: "Sign in", href: "/signin" },
        { label: "Create account", href: "/signup" },
        { label: "Your orders", href: "/account/orders" },
      ],
    },
  ],
  social: [
    { platform: "instagram", label: "Instagram", url: "https://instagram.com" },
    { platform: "x", label: "X", url: "https://x.com" },
    { platform: "youtube", label: "YouTube", url: "https://youtube.com" },
  ],
  legal: [
    { label: "Privacy Policy", href: "/privacy" },
    { label: "Terms of Sale", href: "/terms" },
  ],
  contact: {
    email: "support@next7.com",
    phone: "+1 (415) 555-0134",
    address: "427 Mission Street, Suite 300, San Francisco, CA 94105",
  },
  wordmark: "Next.7",
  tagline: "Considered essentials for clothes, home and tech — shipped worldwide.",
  // Written out rather than derived from `new Date()`: a module-scope clock read
  // is synchronous IO, which fails a prerender under `cacheComponents`.
  copyright: "© 2026 Next.7. All prices in USD.",
  paymentIcons: [...DEMO_FOOTER_PAYMENT_ICONS],
};

export function demoPage(slug: string): Page | null {
  return DEMO_PAGES.find((page) => page.slug === slug) ?? null;
}

export function demoBlog(slug: string): Blog | null {
  return DEMO_BLOGS.find((blog) => blog.slug === slug) ?? null;
}