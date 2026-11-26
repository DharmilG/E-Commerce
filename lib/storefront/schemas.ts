/**
 * Zod contracts for the storefront BFF endpoints the admin UI consumes.
 * Objects are pass-through so a CMS payload may carry fields this UI does not
 * render yet without being corrupted on write-back. Collection endpoints may
 * answer with a bare array or a named envelope; both are accepted and then
 * normalised explicitly (never guessed at the call site).
 */

import { z } from "zod";
import type { RouteKind } from "./allowlist";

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

export const storefrontConfigSchema = z
  .object({
    version: z.string(),
    theme: jsonRecordSchema,
    navigation: z.array(z.unknown()),
    footer: jsonRecordSchema,
    badges: z.array(z.unknown()),
  })
  .passthrough();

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
]);

export function normalizeBadges(value: z.infer<typeof badgesResponseSchema>) {
  if (Array.isArray(value)) return value;
  const badges = (value as Record<string, unknown>).badges;
  if (Array.isArray(badges)) return badges as z.infer<typeof badgeSchema>[];
  throw new Error("badge envelope has no array");
}

/** Writes report success through the status code; their body shape is opaque. */
export const writeResponseSchema = z.unknown();

export function schemaForKind(kind: RouteKind) {
  switch (kind) {
    case "config":
      return storefrontConfigSchema;
    case "config-theme":
    case "config-navigation":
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
