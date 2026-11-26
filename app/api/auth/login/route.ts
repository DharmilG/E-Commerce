/** POST /api/auth/login — validate → storefront BFF → copy HttpOnly cookies. */

import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/http/result";
import { copyAuthCookies, isCsrfSafe, jsonFailure, jsonSuccess, readBody } from "@/lib/bff/respond";
import { callStorefront } from "@/lib/storefront/client";
import { authCookieHeader, isSecureProxyRequest } from "@/lib/storefront/cookies";
import { loginSchema, sessionSchema } from "@/lib/storefront/schemas";

export async function POST(request: NextRequest) {
  if (!isCsrfSafe(request)) return jsonFailure(failure(403, "CROSS_ORIGIN", "Cross-origin write rejected"));
  const body = await readBody(request);
  if (!body.ok) return jsonFailure(failure(400, "VALIDATION_FAILED", "Body must be JSON"));
  const parsed = loginSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonFailure(failure(400, "VALIDATION_FAILED", "Email and password are required"));
  }

  const jar = await cookies();
  const { result, setCookies } = await callStorefront({
    path: "/api/auth/login",
    method: "POST",
    body: parsed.data,
    cookieHeader: authCookieHeader(jar.getAll()),
    schema: sessionSchema,
    crossOrigin: isSecureProxyRequest(request),
  });
  const response = result.ok ? jsonSuccess({ user: result.data.user }) : jsonFailure(result);
  copyAuthCookies(response, setCookies);
  return response;
}
