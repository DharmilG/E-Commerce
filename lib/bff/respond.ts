/** Route-handler helpers: one error envelope, one cookie-copy point. */

import { NextResponse } from "next/server";
import type { ServiceFailure } from "@/lib/http/result";

export function jsonFailure(error: ServiceFailure): NextResponse {
  const status = error.status >= 400 && error.status < 600 ? error.status : 500;
  return NextResponse.json(
    { error: { code: error.code, message: error.message } },
    { status },
  );
}

export function jsonSuccess(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export function copyAuthCookies(response: NextResponse, setCookies: string[]): void {
  for (const cookie of setCookies) response.headers.append("set-cookie", cookie);
}

/**
 * Cookie-authenticated mutations must come from this origin. A missing Origin
 * header is allowed for non-browser clients, which still need the session
 * cookies; a present but foreign origin is rejected before any write.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

/**
 * With SameSite=None cookies the browser will attach the session cross-site,
 * so the Origin check alone is not enough on older clients that omit it.
 * `sec-fetch-site` is the browser's own statement of the initiator; only a
 * same-origin (or header-less/non-browser) mutation may proceed.
 */
export function isCsrfSafe(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin" && fetchSite !== "none") {
    return false;
  }
  return isSameOrigin(request);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false }> {
  try {
    return { ok: true, value: await request.json() };
  } catch {
    return { ok: false };
  }
}
