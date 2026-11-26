/**
 * Server-only session read. Tokens stay in the storefront's HttpOnly cookies;
 * the browser sends them to this origin, this module forwards the two names
 * upstream and gets back `{ user }` — never a token.
 */

import { cookies } from "next/headers";
import type { z } from "zod";
import { failure, type ServiceResult } from "@/lib/http/result";
import { callStorefront } from "@/lib/storefront/client";
import { authCookieHeader } from "@/lib/storefront/cookies";
import { sessionSchema } from "@/lib/storefront/schemas";

export type AuthSession = z.infer<typeof sessionSchema>;

export async function currentSession(): Promise<ServiceResult<AuthSession>> {
  const jar = await cookies();
  const header = authCookieHeader(jar.getAll());
  if (header.length === 0) {
    return failure(401, "UNAUTHENTICATED", "Sign in to continue");
  }
  const { result } = await callStorefront({
    path: "/api/auth/session",
    cookieHeader: header,
    schema: sessionSchema,
  });
  return result;
}
