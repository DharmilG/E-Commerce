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

export function authSetCookies(headers: string[]): string[] {
  // The storefront's cookies are host-only. A Domain attribute copied from a
  // different host would be rejected by the browser or broaden the cookie's
  // scope on this origin, so strip it while keeping every other attribute.
  return headers.filter(isAuthSetCookie).map((header) => header.replace(/;\s*domain=[^;]*/i, ""));
}
