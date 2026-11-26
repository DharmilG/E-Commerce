/** POST /api/auth/logout — forward to the storefront, then expire our copies. */

import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { copyAuthCookies, isCsrfSafe, jsonFailure, jsonSuccess } from "@/lib/bff/respond";
import { failure } from "@/lib/http/result";
import { callStorefront } from "@/lib/storefront/client";
import { authCookieHeader, isSecureProxyRequest } from "@/lib/storefront/cookies";

export async function POST(request: NextRequest) {
  if (!isCsrfSafe(request)) return jsonFailure(failure(403, "CROSS_ORIGIN", "Cross-origin write rejected"));
  const jar = await cookies();
  const { result, setCookies } = await callStorefront({
    path: "/api/auth/logout",
    method: "POST",
    cookieHeader: authCookieHeader(jar.getAll()),
    crossOrigin: isSecureProxyRequest(request),
  });
  const response = result.ok ? jsonSuccess({ ok: true }) : jsonFailure(result);
  copyAuthCookies(response, setCookies);
  return response;
}
