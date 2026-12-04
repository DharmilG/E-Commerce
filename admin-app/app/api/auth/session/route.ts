/** GET /api/auth/session — typed read of the storefront's `{ user }`. */

import { cookies } from "next/headers";
import { failure } from "@/lib/http/result";
import { jsonFailure, jsonSuccess } from "@/lib/bff/respond";
import { callStorefront } from "@/lib/storefront/client";
import { authCookieHeader } from "@/lib/storefront/cookies";
import { sessionSchema } from "@/lib/storefront/schemas";

export async function GET() {
  const jar = await cookies();
  const header = authCookieHeader(jar.getAll());
  if (header.length === 0) return jsonFailure(failure(401, "UNAUTHENTICATED", "Sign in to continue"));
  const { result } = await callStorefront({
    path: "/api/auth/session",
    cookieHeader: header,
    schema: sessionSchema,
  });
  return result.ok ? jsonSuccess({ user: result.data.user }) : jsonFailure(result);
}
