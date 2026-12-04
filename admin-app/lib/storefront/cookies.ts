/**
 * The storefront owns the token pair in HttpOnly cookies scoped to its host.
 * The admin origin cannot read them, so its BFF copies the two names across.
 * Only these two names are ever forwarded or copied — never arbitrary cookies.
 */

export const AUTH_COOKIE_NAMES = ["sf_at", "sf_rt"] as const;

export interface CookieLike {
  name: string;
  value: string;
}

export interface RequestLike {
  url: string;
  headers: { get(name: string): string | null };
}

export function authCookieHeader(cookies: Iterable<CookieLike>): string {
  const pairs: string[] = [];
  for (const cookie of cookies) {
    if (AUTH_COOKIE_NAMES.some((name) => name === cookie.name) && cookie.value.length > 0) {
      pairs.push(`${cookie.name}=${cookie.value}`);
    }
  }
  return pairs.join("; ");
}

export function isAuthSetCookie(header: string): boolean {
  const name = header.split("=", 1)[0].trim().toLowerCase();
  return AUTH_COOKIE_NAMES.some((allowed) => allowed === name);
}

/**
 * The edge terminates TLS and proxies /admin to port 4100. The forwarded
 * protocol is what tells us the browser is on a cross-site HTTPS origin; only
 * then are the cookies promoted to SameSite=None; Secure. A dev HTTP request
 * keeps the storefront's SameSite=Lax face, which browsers accept on localhost.
 */
export function isSecureProxyRequest(request: RequestLike): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  const proto = forwarded && forwarded.length > 0
    ? forwarded.split(",")[0].trim()
    : new URL(request.url).protocol.replace(":", "");
  return proto === "https";
}

export function authSetCookies(headers: string[], options: { crossOrigin?: boolean } = {}): string[] {
  // The storefront's cookies are host-only. A Domain attribute copied from a
  // different host would be rejected by the browser or broaden the cookie's
  // scope on this origin, so strip it while keeping every other attribute.
  return headers.filter(isAuthSetCookie).map((header) => {
    const hostOnly = header.replace(/;\s*domain=[^;]*/i, "");
    if (options.crossOrigin !== true) return hostOnly;
    // SameSite=None is ignored unless Secure is also present; set both here so
    // the cross-origin admin origin cannot end up with a dropped session.
    const sameSite = /;\s*samesite=/i.test(hostOnly)
      ? hostOnly.replace(/;\s*samesite=[^;]*/i, "; SameSite=None")
      : `${hostOnly}; SameSite=None`;
    return /;\s*secure\b/i.test(sameSite) ? sameSite : `${sameSite}; Secure`;
  });
}
