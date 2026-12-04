/** Server-only environment boundary: the only env var this repo owns. */

export const DEFAULT_STOREFRONT_ORIGIN = "http://localhost:3000";

export function storefrontOrigin(): string {
  const raw = process.env.STOREFRONT_ORIGIN;
  const value = raw && raw.trim().length > 0 ? raw.trim() : DEFAULT_STOREFRONT_ORIGIN;
  // Rejecting a relative/odd value here beats shipping a request to an
  // attacker-controlled host because an env var had a typo.
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("STOREFRONT_ORIGIN must be an absolute http(s) URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("STOREFRONT_ORIGIN must be an absolute http(s) URL");
  }
  return url.origin;
}
