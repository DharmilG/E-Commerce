/**
 * Resilient transport — sf-108/sf-109.
 *
 * Wraps the `Perform` a client already receives so the health probe and the
 * fallback are installed at the client root, not at every call site. A client
 * factory supplies a per-method fallback map and gains availability without any
 * change to its method bodies:
 *
 *   return createCatalogClient(
 *     resilientClient(createServiceClient("catalog"), "catalog", {
 *       products:   (req) => demoProductList(req.query),
 *       product:    ()    => null, // 404 stays 404
 *     }),
 *   );
 */

import { withFallback } from "@/lib/resilience/withFallback";
import type { Perform, RequestOptions, ServiceResult } from "@/lib/http/result";
import { serviceHealthy } from "@/lib/services/health";
import type { ServiceName } from "@/lib/services/urls";

export interface ResilientClientOptions {
  /** Fetch used for probes and calls, so a test can drive both. */
  fetchFn?: typeof fetch;
  /** Disable probing (used by tests and write-only clients). */
  probe?: boolean;
}

/**
 * The minimum a fallback is given: the request it is standing in for, narrowed to
 * the fields fallbacks legitimately read. Domain types stay out of this wrapper.
 */
export interface FallbackRequest {
  path: string;
  query?: Record<string, string | number | boolean | null | undefined>;
}

type FallbackFn = (request: FallbackRequest) => unknown;

export function resilientClient(
  perform: Perform,
  service: ServiceName,
  methods: Record<string, FallbackFn>,
  options: ResilientClientOptions = {},
): Perform {
  return async function performResilient<T>(request: RequestOptions<T>): Promise<ServiceResult<T>> {
    const result = await perform<T>(request);
    // A healthy or degraded service that answered is never overridden, so the
    // fallback path only runs for a failure the client already reported.
    if (result.ok) return result;
    // Writes never fall back, and neither does an explicit opt-out.
    if ((request.method ?? "GET") !== "GET") return result;

    const fallbackFor = methods[methodKey(request.path, request.method)];
    if (fallbackFor === undefined) return result;

    if (options.probe !== false) {
      const healthy = await serviceHealthy(service, { fetchFn: options.fetchFn });
      if (healthy === "up") return result;
    }

    const fallback = (fallbackFor as (r: FallbackRequest) => T | null)({
      path: request.path,
      query: request.query,
    });
    if (fallback === null) return result;
    return withFallback<T>({ result, fallback, allowFallback: true });
  };
}

/**
 * The method key is the resource name for the read: the last meaningful segment
 * for a flat route (`/products` → `products`) and the second-to-last for a
 * nested one (`/products/:slug` → `products`). Versioning and service prefixes
 * are noise, and the client factory declines to rely on more shape than that.
 */
export function methodKey(path: string, method?: string): string {
  const segments = path.split("/").filter((segment) => !isNoiseSegment(segment));
  const last = segments.at(-1) ?? "";
  const parent = segments.length >= 2 ? segments[segments.length - 2] : undefined;
  // A resource word as the final segment means the route is flat and siblings
  // under the parent (`/products/facets` → `facets`); anything else with a parent
  // is a child (`/products/linen-shirt` → `products`).
  const key = parent !== undefined && !RESOURCE_WORDS.has(last) ? parent : (last || parent || "");
  return method === "DELETE" ? `delete:${key}` : key;
}

const RESOURCE_WORDS: ReadonlySet<string> = new Set([
  "products",
  "facets",
  "categories",
  "brands",
  "badges",
  "navigation",
  "footer",
  "sections",
  "blogs",
  "pages",
  "search",
  // A resource in its own right, not a child of one: `/search/suggest` keys as
  // `suggest`, the same way `/products/facets` keys as `facets`.
  "suggest",
]);

/** API-versioning and service prefixes carry no method meaning. */
function isNoiseSegment(segment: string): boolean {
  return segment === "api" || /^v\d+$/.test(segment);
}