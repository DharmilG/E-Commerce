/** Server-only config read used by the admin shell and dashboard. */

import { cookies } from "next/headers";
import { callStorefront } from "@/lib/storefront/client";
import { authCookieHeader } from "@/lib/storefront/cookies";
import { storefrontConfigSchema } from "@/lib/storefront/schemas";
import type { StorefrontConfig } from "./model";

export async function getStorefrontConfig() {
  const jar = await cookies();
  const { result } = await callStorefront({
    path: "/api/config/storefront",
    cookieHeader: authCookieHeader(jar.getAll()),
    schema: storefrontConfigSchema,
  });
  if (!result.ok) return result;
  return { ok: true as const, data: result.data as StorefrontConfig };
}
