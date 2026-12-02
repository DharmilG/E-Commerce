import type { MegaMenuGroup } from "@ecom/contracts";
import type { NavSettings } from "./navSettings";

/**
 * Demo nav input — the documented fallback, and nothing else.
 *
 * Since sf-050 the live path is `lib/cms/navigation.ts` (`fetchNavSettings`:
 * cms-svc → stale cache → this object). It is still imported by the resolver
 * tests and by `app/components/page.tsx` (showcase, deleted at launch), which
 * is why it survives — a CMS outage has to render *something*, and a blank
 * navbar is worse than demo chrome.
 *
 * sf-117: this fallback used to advertise five routes the app never mounts
 * (`/new`, `/clothing`, `/brands`, `/sale`, and an announcement CTA to
 * `/shipping`), so a shopper clicking anything in the header during a CMS
 * outage got Next's "this page doesn't exist". Every href below points at a
 * route `app/` actually serves, or at a listing filter the offline catalogue
 * can resolve.
 *
 * It also carries the shop's own brand. The resolver's builtin logo wordmark was
 * "SHOP", which is why the header disagreed with the footer (Next.7) whenever no
 * CMS navigation document existed — i.e. on every fresh install.
 */

/** Browse groups for "All products" — the same shape `megaMenuModel` normalizes. */
const PRODUCT_GROUPS: MegaMenuGroup[] = [
  {
    title: "Clothing",
    items: [
      { label: "Everyday Linen Shirt", href: "/products/linen-shirt", description: "Linen that softens with every wash", badge: { text: "New" } },
      { label: "Merino Crew Sweater", href: "/products/merino-crew", description: "Small-run knitwear, cut in Porto" },
      { label: "Selvedge Denim Jacket", href: "/products/denim-jacket", description: "Workwear-grade denim since 1987", badge: { text: "Sale" } },
      { label: "Pleated Chino", href: "/products/chino", description: "Garment-dyed cotton, pre-shrunk" },
    ],
    columns: 2,
  },
  {
    title: "Shoes",
    items: [
      { label: "Trail Runner", href: "/products/runner", description: "Grip for tarmac and trail", badge: { text: "Sale" } },
      { label: "Suede Loafer", href: "/products/loafer", description: "Unlined suede, leather sole" },
      { label: "Chelsea Boot", href: "/products/chelsea-boot", description: "Goodyear-welted, resolable" },
    ],
    columns: 1,
  },
];

/** Browse groups for the journal link. */
const JOURNAL_GROUPS: MegaMenuGroup[] = [
  {
    title: "From the journal",
    items: [
      { label: "Linen does summer", href: "/blog/linen-does-summer", description: "Why we re-cut the same shirt every year" },
      { label: "Fourteen pieces, one winter", href: "/blog/fourteen-pieces-one-winter", description: "The wardrobe that fits in one drawer" },
      { label: "Who makes your shirt", href: "/blog/who-makes-your-shirt", description: "Fourteen people, two floors, one cutting table" },
    ],
    columns: 1,
  },
];

export const DEMO_NAV_INPUT: NavSettings = {
  shared: {
    logo: {
      imageUrl: "",
      height: 24,
      position: "left",
      // The shop's identity, matching lib/site.ts and the footer wordmark.
      // The resolver builtin said "SHOP", which is what the header painted.
      wordmark: "Next.7",
    },
    announcement: {
      items: [
        {
          text: "Free shipping over $75 — no code needed.",
          cta: { label: "Details", href: "/terms" },
        },
      ],
      showArrows: true,
      dismissible: true,
    },
    links: {
      maxItems: 5,
      items: [
        {
          kind: "custom",
          label: "All products",
          href: "/products",
          groups: PRODUCT_GROUPS,
        },
        {
          kind: "custom",
          label: "Apparel",
          href: "/products?category=apparel",
          groups: [
            {
              title: "Apparel",
              items: [
                { label: "Shirts", href: "/products?category=apparel", description: "Linen, merino and honest denim" },
                { label: "Knitwear", href: "/products?category=apparel", description: "Small runs, cut in Porto" },
              ],
              columns: 1,
            },
          ],
        },
        { kind: "custom", label: "Shoes", href: "/products?category=shoes" },
        {
          kind: "custom",
          label: "Journal",
          href: "/blog",
          groups: JOURNAL_GROUPS,
        },
        { kind: "custom", label: "About", href: "/about" },
      ],
    },
  },
};