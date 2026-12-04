/** GET /api/config/storefront — the admin's only read of public config. */

import { cookies } from "next/headers";
import { hasAdminRole } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/session";
import { jsonFailure, jsonSuccess } from "@/lib/bff/respond";
import { failure } from "@/lib/http/result";
import { callStorefront } from "@/lib/storefront/client";
import { authCookieHeader } from "@/lib/storefront/cookies";
import { storefrontConfigSchema } from "@/lib/storefront/schemas";

export async function GET() {
  const session = await currentSession();
  if (!session.ok) return jsonFailure(session);
  if (!hasAdminRole(session.data.user.roles)) {
    return jsonFailure(failure(403, "FORBIDDEN", "Admin role required"));
  }
  const { result } = await callStorefront({
    path: "/api/config/storefront",
    cookieHeader: authCookieHeader((await cookies()).getAll()),
    schema: storefrontConfigSchema,
  });
  return result.ok ? jsonSuccess(result.data) : jsonFailure(result);
}
