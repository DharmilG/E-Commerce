/** GET/PATCH /api/admin/products/:id/card-settings — sf-077.
 *  Catalog already stores product.card_settings and accepts it on
 *  PATCH /catalog/products/:id; there is no separate card-settings endpoint. */
import type { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/guard";
import { forwardAdmin } from "@/lib/admin/proxy";
import { forbidden, readJson, sameOrigin, toResponse } from "@/lib/bff/handler";

type Ctx = { params: Promise<{ id: string }> };

interface ProductResponse {
  product?: { cardSettings?: Record<string, unknown> };
}

export async function GET(request: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const { identity, error } = await requireAdmin(request);
  if (error !== null) return error;
  const { id } = await params;
  const result = await forwardAdmin<ProductResponse>(request, {
    service: "catalog", path: "/api/v1/catalog/products/id/" + encodeURIComponent(id), identity,
  });
  if (!result.ok) return toResponse(result);
  return toResponse({ ok: true, data: result.data.product?.cardSettings ?? {} });
}

export async function PATCH(request: NextRequest, { params }: Ctx): Promise<NextResponse> {
  if (!sameOrigin(request)) return forbidden();
  const { identity, error } = await requireAdmin(request);
  if (error !== null) return error;
  const { id } = await params;
  const settings = await readJson(request);
  return toResponse(await forwardAdmin(request, {
    service: "catalog", path: "/api/v1/catalog/products/" + encodeURIComponent(id),
    method: "PATCH", body: { cardSettings: settings }, identity,
  }));
}
