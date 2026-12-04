/**
 * The admin BFF is a pass-through with an allowlist, not a general proxy: an
 * unknown path or method is rejected before any upstream request is made.
 * Pure: no fetch, no framework imports.
 */

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RouteKind =
  | "config"
  | "config-theme"
  | "config-navigation"
  | "preview-token"
  | "config-footer"
  | "sections"
  | "sections-reorder"
  | "sections-clone"
  | "section"
  | "page"
  | "blogs"
  | "blog"
  | "product-card"
  | "badges"
  | "orders"
  | "order";

export interface AdminRoute {
  kind: RouteKind;
  pattern: RegExp;
  methods: readonly Method[];
}

/**
 * Explicit upstream paths for the theme screen. Both are reached through the
 * storefront origin with the copied HttpOnly pair; an unreviewed CMS path can
 * never enter the browser or the generic proxy by accident.
 */
export const THEME_READ_PATH = "/api/config/storefront";
export const THEME_WRITE_PATH = "/api/v1/cms/admin/settings/global";

/**
 * Navigation stays on the storefront BFF route for both verbs. Its upstream is
 * an allowlisted admin endpoint, never a CMS URL — the browser and this proxy
 * must not learn a service path. Rejected: a `/api/v1/cms/navigation` mapping,
 * which would bypass the storefront's admin guard.
 */
export const NAVIGATION_PATH = "/api/admin/config/navigation";

/**
 * Preview tokens are minted by the storefront BFF, never by this app and never
 * by a browser call to cms-svc. The route stays in the same allowlist/guard as
 * every other admin proxy call so an unauthenticated merchant cannot mint one.
 */
export const PREVIEW_TOKEN_PATH = "/api/admin/preview/token";

export const EXPLICIT_UPSTREAM_PATHS: Readonly<Record<string, Method[]>> = {
  [THEME_READ_PATH]: ["GET"],
  [THEME_WRITE_PATH]: ["PUT"],
  [NAVIGATION_PATH]: ["GET", "PUT"],
  [PREVIEW_TOKEN_PATH]: ["GET"],
};

/** Null means "forward the admin-bff path unchanged" (the other screens). */
export function upstreamPathFor(kind: RouteKind, method: Method): string | null {
  if (kind === "config" || (kind === "config-theme" && method === "GET")) return THEME_READ_PATH;
  if (kind === "config-theme" && method !== "GET") return THEME_WRITE_PATH;
  if (kind === "config-navigation") return NAVIGATION_PATH;
  if (kind === "preview-token") return PREVIEW_TOKEN_PATH;
  return null;
}

export const ADMIN_ROUTES: readonly AdminRoute[] = [
  { kind: "config", pattern: /^\/api\/config\/storefront$/, methods: ["GET"] },
  { kind: "config-theme", pattern: /^\/api\/admin\/config\/theme$/, methods: ["GET", "PUT"] },
  { kind: "config-navigation", pattern: /^\/api\/admin\/config\/navigation$/, methods: ["GET", "PUT"] },
  { kind: "preview-token", pattern: /^\/api\/admin\/preview\/token$/, methods: ["GET"] },
  { kind: "config-footer", pattern: /^\/api\/admin\/config\/footer$/, methods: ["GET", "PUT"] },
  { kind: "sections", pattern: /^\/api\/admin\/sections$/, methods: ["GET", "POST"] },
  // `reorder` must be matched before the `:id` routes or it becomes an id.
  { kind: "sections-reorder", pattern: /^\/api\/admin\/sections\/reorder$/, methods: ["POST"] },
  { kind: "sections-clone", pattern: /^\/api\/admin\/sections\/([^/]+)\/clone$/, methods: ["POST"] },
  { kind: "section", pattern: /^\/api\/admin\/sections\/([^/]+)$/, methods: ["PATCH", "DELETE"] },
  { kind: "page", pattern: /^\/api\/admin\/pages\/([^/]+)$/, methods: ["GET", "PATCH"] },
  { kind: "blogs", pattern: /^\/api\/admin\/blogs$/, methods: ["GET", "POST"] },
  { kind: "blog", pattern: /^\/api\/admin\/blogs\/([^/]+)$/, methods: ["PATCH", "DELETE"] },
  { kind: "product-card", pattern: /^\/api\/admin\/products\/([^/]+)\/card-settings$/, methods: ["GET", "PATCH"] },
  { kind: "badges", pattern: /^\/api\/admin\/badges$/, methods: ["GET"] },
  { kind: "orders", pattern: /^\/api\/admin\/orders$/, methods: ["GET"] },
  { kind: "order", pattern: /^\/api\/admin\/orders\/([^/]+)$/, methods: ["GET"] },
];

export interface ResolvedAdminRoute {
  kind: RouteKind;
  methods: readonly Method[];
  params: Record<string, string>;
}

export function resolveAdminRoute(pathname: string): ResolvedAdminRoute | null {
  for (const route of ADMIN_ROUTES) {
    const match = route.pattern.exec(pathname);
    if (!match) continue;
    const params: Record<string, string> = {};
    if (route.kind === "sections-clone") params.id = decodeURIComponent(match[1]);
    if (route.kind === "section") params.id = decodeURIComponent(match[1]);
    if (route.kind === "page") params.pageKey = decodeURIComponent(match[1]);
    if (route.kind === "blog") params.id = decodeURIComponent(match[1]);
    if (route.kind === "product-card") params.id = decodeURIComponent(match[1]);
    if (route.kind === "order") params.id = decodeURIComponent(match[1]);
    return { kind: route.kind, methods: route.methods, params };
  }
  return null;
}

export function allowsMethod(route: ResolvedAdminRoute, method: Method): boolean {
  return route.methods.some((allowed) => allowed === method);
}

export function allowsExplicitUpstream(path: string, method: Method): boolean {
  const methods = EXPLICIT_UPSTREAM_PATHS[path];
  return methods !== undefined && methods.some((allowed) => allowed === method);
}
