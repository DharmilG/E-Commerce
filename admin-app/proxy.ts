/**
 * Optimistic navigation guard only: no cookie means no session. The real
 * authorisation decision (role + live session) happens in app/(admin)/layout.tsx
 * and again in every BFF handler. Proxy must not do slow data fetching.
 */

import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE_NAMES } from "@/lib/storefront/cookies";

export function proxy(request: NextRequest) {
  const hasSession = AUTH_COOKIE_NAMES.some((name) => {
    const value = request.cookies.get(name)?.value;
    return typeof value === "string" && value.length > 0;
  });
  if (hasSession) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = "/signin";
  url.search = "";
  url.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(url);
}

export const config = {
  // Literals: the matcher is a compile-time construct.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|signin).*)"],
};
