/** POST /api/auth/logout — forward to the storefront, then expire our copies. */

import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { copyAuthCookies, jsonFailure, jsonSuccess } from "@/lib/bff/respond";
import { callStorefront } from "@/lib/storefront/client";
import { authCookieHeader } from "@/lib/storefront/cookies";

export async function POST(_request: NextRequest) {
  const jar = await cookies();
  const { result, setCookies } = await callStorefront({
    path: "/api/auth/logout",
    method: "POST",
    cookieHeader: authCookieHeader(jar.getAll()),
  });
  const response = result.ok ? jsonSuccess({ ok: true }) : jsonFailure(result);
  copyAuthCookies(response, setCookies);
  return response;
}
