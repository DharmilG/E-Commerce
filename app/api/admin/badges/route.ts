/** GET /api/admin/badges — sf-077. Badges live in catalog-svc, not CMS. */
import type { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/guard";
import { forwardAdmin } from "@/lib/admin/proxy";
import { toResponse } from "@/lib/bff/handler";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const { identity, error } = await requireAdmin(request);
  if (error !== null) return error;
  return toResponse(await forwardAdmin(request, {
    service: "catalog", path: "/api/v1/catalog/badges?activeOnly=false", identity,
  }));
}