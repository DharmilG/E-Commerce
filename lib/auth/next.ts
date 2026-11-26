/** Pure `?next=` guard: only local absolute paths may be echoed into a redirect. */

export function safeNextPath(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  // Browsers treat `\` as `/` in URLs, so `/\evil.test` is an open redirect.
  if (
    typeof raw !== "string" ||
    raw.length === 0 ||
    !raw.startsWith("/") ||
    raw.startsWith("//") ||
    raw.includes("\\")
  ) {
    return "/";
  }
  try {
    const parsed = new URL(raw, "http://admin.local");
    return parsed.origin === "http://admin.local" ? `${parsed.pathname}${parsed.search}` : "/";
  } catch {
    return "/";
  }
}
