/** POST /api/admin/sections/:id/clone → CMS POST admin/sections/clone.
 *  The CMS clones a whole pageKey; the admin sends { fromPageKey, toPageKey }
 *  in the body. The path id is validated but not used as a CMS path segment. */
import type { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/guard";
import { forwardAdmin } from "@/lib/admin/proxy";
import { forbidden, readJson, sameOrigin, toResponse } from "@/lib/bff/handler";

type Ctx = { params: Promise<{ id: string }> };
const PATH = "/api/v1/cms/admin/sections/clone";

export async function POST(request: NextRequest, { params }: Ctx): Promise<NextResponse> {
  if (!sameOrigin(request)) return forbidden();
  const { identity, error } = await requireAdmin(request);
  if (error !== null) return error;
  await params;
  return toResponse(await forwardAdmin(request, {
    service: "cms", path: PATH, method: "POST", body: await readJson(request), identity,
  }), { status: 201 });
}
