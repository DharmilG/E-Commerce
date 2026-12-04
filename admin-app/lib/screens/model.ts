/** Pure screen catalogue + field descriptors. No React, no fetch. */

import type { FieldKind } from "@/lib/ui/field";

export type ScreenKey =
  | "dashboard"
  | "theme"
  | "navigation"
  | "footer"
  | "sections"
  | "pages"
  | "page"
  | "blogs"
  | "catalog"
  | "orders";

export interface ScreenDescriptor {
  key: ScreenKey;
  href: string;
  label: string;
  description: string;
}

/** Admin chrome, not storefront content: routes exist regardless of CMS data. */
export const ADMIN_SCREENS: readonly ScreenDescriptor[] = [
  { key: "dashboard", href: "/", label: "Dashboard", description: "Configuration version and service status" },
  { key: "theme", href: "/theme", label: "Theme", description: "Colours, radius and typography tokens" },
  { key: "navigation", href: "/navigation", label: "Navigation", description: "Storefront navigation document" },
  { key: "footer", href: "/footer", label: "Footer", description: "Storefront footer document" },
  { key: "sections", href: "/sections", label: "Sections", description: "Create, edit, reorder, clone and publish sections" },
  { key: "pages", href: "/pages", label: "Pages", description: "CMS pages discovered from navigation" },
  { key: "blogs", href: "/blogs", label: "Blogs", description: "Blog posts and their publication state" },
  { key: "catalog", href: "/catalog", label: "Catalog", description: "Badges and product-card settings" },
  { key: "orders", href: "/orders", label: "Orders", description: "Order list and detail" },
];

export function resolveScreen(key: ScreenKey): ScreenDescriptor {
  const found = ADMIN_SCREENS.find((screen) => screen.key === key);
  return found !== undefined ? found : ADMIN_SCREENS[0];
}

export interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  placeholder?: string;
  help?: string;
  options?: readonly string[];
}

export type FieldScreen = "navigation" | "footer" | "page" | "blog" | "section" | "product-card" | "badge";

export const SCREEN_FIELDS: Readonly<Record<FieldScreen, readonly FieldSpec[]>> = {
  navigation: [
    { key: "brandLabel", label: "Brand label", kind: "text", required: true },
    { key: "items", label: "Links (JSON array)", kind: "textarea", help: "Each item: { label, href }" },
  ],
  footer: [
    { key: "wordmark", label: "Wordmark", kind: "text" },
    { key: "tagline", label: "Tagline", kind: "text" },
    { key: "columns", label: "Columns (JSON array)", kind: "textarea" },
    { key: "social", label: "Social links (JSON array)", kind: "textarea" },
    { key: "legal", label: "Legal links (JSON array)", kind: "textarea" },
    { key: "contact", label: "Contact (JSON object)", kind: "textarea" },
    { key: "logo", label: "Logo reference", kind: "text" },
    { key: "paymentIcons", label: "Payment icons (JSON array)", kind: "textarea" },
    { key: "copyright", label: "Copyright", kind: "text" },
  ],
  page: [
    { key: "title", label: "Page title", kind: "text", required: true },
    { key: "seo", label: "SEO (JSON object)", kind: "textarea" },
    { key: "blocks", label: "Blocks (JSON array)", kind: "textarea", required: true },
    { key: "isActive", label: "Visible to shoppers", kind: "toggle" },
  ],
  blog: [
    { key: "title", label: "Title", kind: "text", required: true },
    { key: "slug", label: "Slug", kind: "text", required: true },
    { key: "status", label: "Status", kind: "select", options: ["draft", "published"], required: true },
    { key: "categoryId", label: "Category ID", kind: "text", required: true },
    { key: "content", label: "Content (JSON array)", kind: "textarea", required: true },
    { key: "excerpt", label: "Excerpt", kind: "textarea" },
    { key: "seo", label: "SEO (JSON object)", kind: "textarea" },
  ],
  section: [
    { key: "key", label: "Section key", kind: "text", required: true },
    {
      key: "type",
      label: "Type",
      kind: "select",
      required: true,
      options: [
        "hero", "banner", "featured_products", "category_showcase", "brand_strip",
        "blog_teaser", "testimonial", "pdp_description", "pdp_details", "pdp_reviews",
        "pdp_related", "pdp_trust", "pdp_story", "pdp_faq",
      ],
    },
    { key: "pageKey", label: "Page key", kind: "text", required: true },
    { key: "title", label: "Title", kind: "text" },
    { key: "content", label: "Content (JSON object)", kind: "textarea", required: true },
    { key: "settings", label: "Settings (JSON object)", kind: "textarea" },
    { key: "isActive", label: "Visible to shoppers", kind: "toggle" },
  ],
  "product-card": [
    { key: "showBadge", label: "Show badge", kind: "toggle" },
    { key: "badgePosition", label: "Badge position", kind: "select", options: ["top-left", "top-right", "bottom-left"] },
    { key: "showPrice", label: "Show price", kind: "toggle" },
  ],
  badge: [
    { key: "name", label: "Name", kind: "text", required: true },
    { key: "tone", label: "Tone", kind: "text" },
    { key: "bg", label: "Background", kind: "text" },
    { key: "text", label: "Text", kind: "text" },
  ],
};

/**
 * Labels here describe CMS form fields only. Admin navigation labels stay
 * static so merchant config cannot re-label the tool's own chrome.
 */
export function resolveFields(
  screen: FieldScreen,
  labels: Record<string, unknown> = {},
): FieldSpec[] {
  return SCREEN_FIELDS[screen].map((field) => {
    const override = labels[field.key];
    return typeof override === "string" && override.length > 0 ? { ...field, label: override } : { ...field };
  });
}
