/**
 * Zod contracts for the storefront BFF endpoints the admin UI consumes.
 * Objects are pass-through so a CMS payload may carry fields this UI does not
 * render yet without being corrupted on write-back. Collection endpoints may
 * answer with a bare array or a named envelope; both are accepted and then
 * normalised explicitly (never guessed at the call site).
 */

import { z } from "zod";
import type { Method, RouteKind } from "./allowlist";

export const jsonRecordSchema = z.record(z.string(), z.unknown());

export const authUserSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    roles: z.array(z.string()),
  })
  .passthrough();

export const sessionSchema = z.object({ user: authUserSchema }).passthrough();

export const loginSchema = z.object({
  email: z.string().trim().min(3),
  password: z.string().min(1),
});

/** Resolved CSS vars: concrete strings/numbers, never the empty sentinel. */
export const resolvedThemeSchema = z.record(z.string(), z.union([z.string(), z.number()]));

/**
 * Contracts 2.2.0 preview metadata. The admin reads the param/url names from
 * the versioned config envelope instead of hardcoding a storefront route; a
 * malformed metadata block is a contract mismatch, never a silent default.
 */
const previewTokenUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (value) =>
      (value.startsWith("/") && !value.startsWith("//")) ||
      /^https?:\/\//i.test(value),
    "tokenUrl must be an internal path or an http(s) URL",
  );

export const previewMetadataSchema = z
  .object({
    tokenUrl: previewTokenUrlSchema,
    queryParam: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z][A-Za-z0-9_-]*$/, "must be a query parameter name"),
    headerName: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z][A-Za-z0-9-]*$/, "must be an HTTP header name"),
  })
  .strict();

export type PreviewMetadata = z.infer<typeof previewMetadataSchema>;

/** Used only when a 2.1.x storefront omits the optional metadata block. */
export const DEFAULT_PREVIEW_METADATA: PreviewMetadata = {
  tokenUrl: "/api/admin/preview/token",
  queryParam: "preview",
  headerName: "x-preview-token",
};

/** Body of the storefront preview-token BFF route; the only token the UI sees. */
export const previewTokenSchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .regex(/^[A-Za-z0-9._~-]+$/, "token must be an opaque URL-safe value"),
    expiresAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), "expiresAt must be a date"),
  })
  .strict();

export type PreviewToken = z.infer<typeof previewTokenSchema>;

/**
 * Contracts 2.2.0: `configVersion` is the semver-like shape version and
 * `revision` is the numeric CMS revision. The deprecated numeric `version`
 * alias is accepted for one release only; a string `version` is not an alias.
 */
const configEnvelopeSchema = z
  .object({
    configVersion: z.string(),
    revision: z.number().optional(),
    version: z.number().optional(),
    theme: resolvedThemeSchema,
    palette: jsonRecordSchema.optional(),
    navigation: z.union([z.array(z.unknown()), jsonRecordSchema]),
    footer: jsonRecordSchema,
    badges: z.array(z.unknown()),
    preview: previewMetadataSchema.optional(),
  })
  .passthrough()
  .superRefine((value, context) => {
    if (value.revision === undefined && value.version === undefined) {
      context.addIssue({ code: "custom", path: ["revision"], message: "revision is required" });
    }
  });

export function normalizeNavigation(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const shared = value as { shared?: { links?: { items?: unknown } } };
  const items = shared?.shared?.links?.items;
  return Array.isArray(items) ? items : [];
}

export const storefrontConfigSchema = configEnvelopeSchema.transform((raw) => ({
  ...raw,
  revision: raw.revision !== undefined ? raw.revision : (raw.version as number),
  navigation: normalizeNavigation(raw.navigation),
}));

/** Theme writes carry the contract version; only `theme` reaches the CMS. */
export const themeWriteSchema = z
  .object({ configVersion: z.string(), theme: jsonRecordSchema })
  .strict();

export function extractThemeWrite(body: unknown): { ok: true; configVersion: string; theme: Record<string, unknown> } | { ok: false } {
  const parsed = themeWriteSchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  return { ok: true, configVersion: parsed.data.configVersion, theme: parsed.data.theme };
}

/** Contracts 2.2.0 navigation href: protocol-relative and script URLs fail. */
export const navHrefSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (value) =>
      (value.startsWith("/") && !value.startsWith("//")) ||
      /^https?:\/\//i.test(value),
    "href must be an internal path or an http(s) URL",
  );

export const navBadgeSchema = z.object({ text: z.string().min(1).max(24) }).strict();

export const megaMenuLinkItemSchema = z
  .object({
    label: z.string().min(1).max(64),
    href: navHrefSchema,
    description: z.string().max(200).optional(),
    badge: navBadgeSchema.optional(),
  })
  .strict();

export const navImageRefSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine((value) => !/^\s*(?:javascript|data):/i.test(value), "must be a media key or URL");

export const megaMenuPromoSchema = z
  .object({
    title: z.string().min(1).max(80),
    href: navHrefSchema,
    description: z.string().max(200).optional(),
    imageUrl: z.union([navImageRefSchema, z.literal("")]).optional(),
    badge: navBadgeSchema.optional(),
  })
  .strict();

export const megaMenuGroupSchema = z
  .object({
    title: z.string().min(1).max(64),
    items: z.array(megaMenuLinkItemSchema).min(1).max(12),
    columns: z.number().int().min(1).max(4).optional(),
    promo: megaMenuPromoSchema.optional(),
  })
  .strict();

export type MegaMenuLinkItemPayload = z.infer<typeof megaMenuLinkItemSchema>;
export type MegaMenuPromoPayload = z.infer<typeof megaMenuPromoSchema>;
export type MegaMenuGroupPayload = z.infer<typeof megaMenuGroupSchema>;

/**
 * Groups are strict because the CMS PUT pipe is strict; the enclosing
 * levels stay pass-through so nav fields this UI does not render survive a
 * write-back. Rejected: mirroring the CMS's fully strict envelope — one new
 * CMS field would turn every admin read into a contract mismatch.
 */
export const navSettingsSchema = z
  .object({
    shared: z
      .object({
        links: z
          .object({
            items: z
              .array(
                z
                  .object({
                    kind: z.enum(["category", "custom"]).optional(),
                    label: z.string().optional(),
                    href: z.string().optional(),
                    groups: z.array(megaMenuGroupSchema).max(6).optional(),
                  })
                  .passthrough(),
              )
              .optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export type NavSettingsDocument = z.infer<typeof navSettingsSchema>;

export const navigationResponseSchema = z
  .object({
    navbar: navSettingsSchema,
    version: z.number().int().nonnegative(),
    configured: z.boolean().optional(),
  })
  .passthrough();

export function extractNavigationWrite(
  body: unknown,
): { ok: true; document: NavSettingsDocument } | { ok: false; message: string } {
  const parsed = navSettingsSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first !== undefined ? first.path.join(".") || "body" : "body";
    return { ok: false, message: `${where}: ${first?.message ?? "invalid navigation document"}` };
  }
  return { ok: true, document: parsed.data };
}

export const entitySchema = z
  .object({
    id: z.string().optional(),
    slug: z.string().optional(),
    key: z.string().optional(),
    pageKey: z.string().optional(),
    title: z.string().optional(),
    name: z.string().optional(),
    label: z.string().optional(),
    status: z.string().optional(),
    published: z.boolean().optional(),
    enabled: z.boolean().optional(),
    order: z.number().optional(),
    previewUrl: z.string().optional(),
    href: z.string().optional(),
  })
  .passthrough();

export type Entity = z.infer<typeof entitySchema>;

export const entitiesSchema = z.array(entitySchema);

export const entitiesResponseSchema = z.union([
  entitiesSchema,
  z.object({ sections: entitiesSchema }).passthrough(),
  z.object({ blogs: entitiesSchema }).passthrough(),
  z.object({ items: entitiesSchema }).passthrough(),
  z.object({ data: entitiesSchema }).passthrough(),
]);

export type EntitiesResponse = z.infer<typeof entitiesResponseSchema>;

export function normalizeEntities(value: EntitiesResponse): Entity[] {
  if (Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  for (const key of ["sections", "blogs", "items", "data"]) {
    const candidate = record[key];
    if (Array.isArray(candidate)) return candidate as Entity[];
  }
  // The union guarantees an array; reaching here means the schema was bypassed.
  throw new Error("collection envelope has no array");
}

export const orderSchema = z
  .object({
    id: z.string(),
    email: z.string().optional(),
    status: z.string().optional(),
    total: z.number().optional(),
    currency: z.string().optional(),
    createdAt: z.string().optional(),
    items: z.array(z.unknown()).optional(),
  })
  .passthrough();

export type Order = z.infer<typeof orderSchema>;

export const ordersSchema = z.array(orderSchema);

export const ordersResponseSchema = z.union([
  ordersSchema,
  z.object({ orders: ordersSchema }).passthrough(),
  z.object({ items: ordersSchema }).passthrough(),
  z.object({ data: ordersSchema }).passthrough(),
]);

export type OrdersResponse = z.infer<typeof ordersResponseSchema>;

export function normalizeOrders(value: OrdersResponse): Order[] {
  if (Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  for (const key of ["orders", "items", "data"]) {
    const candidate = record[key];
    if (Array.isArray(candidate)) return candidate as Order[];
  }
  throw new Error("order envelope has no array");
}

export const orderResponseSchema = z.union([
  orderSchema,
  z.object({ order: orderSchema }).passthrough(),
]);

export function normalizeOrder(value: z.infer<typeof orderResponseSchema>): Order {
  const record = value as Record<string, unknown>;
  return (record.order !== undefined ? record.order : value) as Order;
}

export const badgeSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().optional(),
    tone: z.string().optional(),
    bg: z.string().optional(),
    text: z.string().optional(),
    border: z.string().optional(),
  })
  .passthrough();

export const badgesSchema = z.array(badgeSchema);

export const badgesResponseSchema = z.union([
  badgesSchema,
  z.object({ badges: badgesSchema }).passthrough(),
  // catalog-svc serves badges as { data: [...] } from its public controller.
  z.object({ data: badgesSchema }).passthrough(),
]);

export function normalizeBadges(value: z.infer<typeof badgesResponseSchema>) {
  if (Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  for (const key of ["badges", "data"]) {
    const badges = record[key];
    if (Array.isArray(badges)) return badges as z.infer<typeof badgeSchema>[];
  }
  throw new Error("badge envelope has no array");
}

/** Writes report success through the status code; their body shape is opaque. */
export const writeResponseSchema = z.unknown();

export function schemaForKind(kind: RouteKind, method?: Method) {
  // Writes report success through the status code; the upstream response body
  // is a created entity or an empty 204, never the read envelope of the kind.
  // Navigation is the exception: its PUT returns the same nav document as GET.
  if (method !== undefined && method !== "GET" && kind !== "config-navigation") {
    return writeResponseSchema;
  }
  switch (kind) {
    case "config":
    case "config-theme":
      return method === "PUT" ? writeResponseSchema : storefrontConfigSchema;
    case "config-navigation":
      return navigationResponseSchema;
    case "preview-token":
      return previewTokenSchema;
    case "config-footer":
    case "page":
    case "product-card":
      return jsonRecordSchema;
    case "sections":
    case "blogs":
      return entitiesResponseSchema;
    case "badges":
      return badgesResponseSchema;
    case "orders":
      return ordersResponseSchema;
    case "order":
      return orderResponseSchema;
    default:
      return writeResponseSchema;
  }
}
