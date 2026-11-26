/**
 * Allowlisted, role-guarded pass-through to the storefront's /api/admin/*.
 * One policy point instead of repeating cookie forwarding and the role check
 * in a dozen handlers; rejected paths never reach the upstream.
 */

import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import type { ZodType } from "zod";
import { copyAuthCookies, isCsrfSafe, isRecord, jsonFailure, jsonSuccess, readBody } from "@/lib/bff/respond";
import { hasAdminRole } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/session";
import { failure } from "@/lib/http/result";
import { allowsMethod, resolveAdminRoute, type Method } from "@/lib/storefront/allowlist";
import { callStorefront } from "@/lib/storefront/client";
import { authCookieHeader, isSecureProxyRequest } from "@/lib/storefront/cookies";
import { schemaForKind } from "@/lib/storefront/schemas";

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

async function handle(request: NextRequest, context: RouteContext, method: Method) {
  if (method !== "GET" && !isCsrfSafe(request)) {
    return jsonFailure(failure(403, "CROSS_ORIGIN", "Cross-origin write rejected"));
  }
  const { path } = await context.params;
  const pathname = `/api/admin/${path.map((part) => encodeURIComponent(part)).join("/")}`;
  const route = resolveAdminRoute(pathname);
  if (!route) return jsonFailure(failure(404, "ROUTE_NOT_ALLOWED", "Unknown admin endpoint"));
  if (!allowsMethod(route, method)) {
    return jsonFailure(failure(405, "METHOD_NOT_ALLOWED", "Method not allowed for this endpoint"));
  }

  const session = await currentSession();
  if (!session.ok) return jsonFailure(session);
  if (!hasAdminRole(session.data.user.roles)) {
    return jsonFailure(failure(403, "FORBIDDEN", "Admin role required"));
  }

  let body: unknown;
  if (method !== "GET") {
    const parsed = await readBody(request);
    if (!parsed.ok || !isRecord(parsed.value)) {
      return jsonFailure(failure(400, "VALIDATION_FAILED", "Body must be a JSON object"));
    }
    body = parsed.value;
  }

  const query: Record<string, string> = {};
  request.nextUrl.searchParams.forEach((value, key) => {
    query[key] = value;
  });

  const schema = schemaForKind(route.kind) as ZodType<unknown>;
  const { result, setCookies } = await callStorefront({
    path: pathname,
    method,
    query,
    body,
    cookieHeader: authCookieHeader((await cookies()).getAll()),
    schema,
    crossOrigin: isSecureProxyRequest(request),
  });
  const response = result.ok ? jsonSuccess(result.data) : jsonFailure(result);
  copyAuthCookies(response, setCookies);
  return response;
}

export function GET(request: NextRequest, context: RouteContext) {
  return handle(request, context, "GET");
}
export function POST(request: NextRequest, context: RouteContext) {
  return handle(request, context, "POST");
}
export function PUT(request: NextRequest, context: RouteContext) {
  return handle(request, context, "PUT");
}
export function PATCH(request: NextRequest, context: RouteContext) {
  return handle(request, context, "PATCH");
}
export function DELETE(request: NextRequest, context: RouteContext) {
  return handle(request, context, "DELETE");
}
