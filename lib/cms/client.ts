/**
 * CMS client — sf-050
 * (Documentation/services/cms.md · 1.Architecture.md §6.5)
 *
 * Server-only. The one place the storefront talks to cms-svc, so the tag
 * vocabulary and the budget live here rather than at each call site.
 *
 * Published requests are Next Data Cache reads:
 *   fetch(url, { next: { tags: [tag], revalidate: 300 } })
 * which is what makes `POST /api/revalidate` → `revalidateTag(tag, 'max')`
 * actually drop something. A plain `fetch` here would still render, it just
 * would never be invalidatable — the webhook would be decoration.
 *
 * sf-096: a request carrying a preview token is `cache: "no-store"` instead.
 * The token is a header and therefore invisible to the Data Cache key; sharing
 * the published entry would let a draft answer a shopper. The policy lives in
 * `lib/cms/cachePolicy.ts` so the rule has one testable home.
 *
 * WHY null instead of throwing: every caller has a documented fallback
 * (`fetchAuthSettings` → builtins, `fetchNavSettings` → DEMO_NAV_INPUT), so a
 * CMS outage must be a value, not an exception. The same reason the timeout is
 * 2 s: a slow CMS is a slow render, and a shopper would rather see yesterday's
 * navbar than a blank one.
 *
 * sf-116: the content reads (sections, footer, blogs, blog, page) substitute
 * the committed demo documents from `lib/fallback/demoCms.ts` when cms-svc is
 * unreachable, so home, journal, legal pages and footer stay browsable during
 * an outage. The rule is the same one `lib/resilience/withFallback.ts` owns for
 * the other services: **only an outage substitutes** — a genuine 404 stays a
 * 404 (I-02), a 400 stays a 400 (our own bad key), and a preview token never
 * substitutes because an admin reading a draft must not be shown a demo.
 *
 * Note on validation: the settings readers keep the historical envelope guard
 * (`version` is a number, the payload is an object) because their fallbacks
 * already treat a wrong-typed field as a miss. The sf-060 readers
 * (`getFooter`/`listBlogs`/`getBlog`/`getPage`) instead parse through the
 * `@ecom/contracts` response schemas, while `getSections` validates the
 * envelope and parses per-section so one unknown section cannot blank the
 * page.
 */

import {
  blogListResponseSchema,
  blogSchema,
  type Blog,
  type BlogListResponse,
  footerResponseSchema,
  type FooterResponse,
  navResponseSchema,
  pageSchema,
  pageSettingsResponseSchema,
  type Page,
  sectionListEnvelopeSchema,
  sectionSchema,
  type SectionListResponse,
  themeResponseSchema,
} from "@ecom/contracts";
import type { AuthSettings } from "@/lib/auth/settings";
import {
  DEMO_BLOGS,
  DEMO_FOOTER,
  DEMO_HOME_SECTIONS,
  demoBlog,
  demoPage,
} from "@/lib/fallback/demoCms";
import type { ThemeSettings } from "@/lib/cms/themeSettings";
import { serviceUrl } from "@/lib/services/urls";
import type { NavSettings } from "@/lib/shell/navSettings";
import { CMS_REVALIDATE_SECONDS, cmsFetchCache } from "./cachePolicy";
import { cmsTag, isPageKey } from "./tags";

export { CMS_REVALIDATE_SECONDS } from "./cachePolicy";

export const CMS_TIMEOUT_MS = 2000;

/** The page key whose offline content is committed in `lib/fallback/demoCms.ts`. */
const DEMO_HOME_KEY = "homepage";

/**
 * The outage test every substitution shares: the read produced no body *and*
 * the reason was not an answer. A 404 is an answer (the document is absent), a
 * 400 is our own bad key, and only a network failure or a 5xx is the service
 * being down. Mirrors `lib/resilience/withFallback.ts`, which owns the same
 * rule for every other service.
 */
function isOutage(read: CmsRead<unknown>): boolean {
  return read.data === null && (read.status === 0 || read.status >= 500);
}

/**
 * I-02: distinguish "the service answered" from "the service failed" and from
 * "the document genuinely does not exist". A 404 is the only absence a route may
 * turn into notFound(); every other non-2xx or bad body is an outage.
 */
export interface CmsRead<T> {
  data: T | null;
  status: number;
  code: string | null;
}
export function cmsMissing<T>(status: number, code: string | null = null): CmsRead<T> {
  return { data: null, status, code };
}
export function cmsFound<T>(data: T): CmsRead<T> {
  return { data, status: 200, code: null };
}

export interface CmsPageSettings {
  settings: AuthSettings;
  version: number;
}

export interface CmsGlobalSettings {
  theme: ThemeSettings;
  version: number;
}

export interface CmsNavigation {
  navbar: NavSettings;
  version: number;
}

export interface CmsClient {
  getPageSettings(pageKey: string): Promise<CmsRead<CmsPageSettings>>;
  getGlobalSettings(): Promise<CmsRead<CmsGlobalSettings>>;
  getNavigation(): Promise<CmsRead<CmsNavigation>>;
  /** contracts 2.1.0 adds optional `state` and `configured`; older responses omit them. */
  getSections(pageKey: string): Promise<CmsRead<SectionListResponse & { state?: "missing" | "empty" | "published"; skipped?: SectionSkip[] }>>;
  getFooter(): Promise<CmsRead<FooterResponse>>;
  listBlogs(query?: CmsBlogListQuery): Promise<CmsRead<BlogListResponse>>;
  getBlog(slug: string): Promise<CmsRead<Blog>>;
  getPage(slug: string): Promise<CmsRead<Page>>;
}

export interface CmsBlogListQuery {
  category?: string;
  cursor?: string;
  limit?: number;
}

export interface CmsClientOptions {
  baseUrl: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  revalidateSeconds?: number;
  /** Preview token for inactive/draft reads; cms-svc ignores invalid tokens. */
  previewToken?: string | null;
}

/**
 * Where cms-svc lives. Read at call time, not at module load, so a test can
 * set the variable before importing. The registry owns the fallback and the
 * trailing-slash trim; `CMS_BASE_URL` keeps its historic name.
 */
export function cmsBaseUrl(): string {
  return serviceUrl("cms", process.env.CMS_BASE_URL);
}

export function createCmsClient(options: CmsClientOptions): CmsClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? CMS_TIMEOUT_MS;
  const revalidate = options.revalidateSeconds ?? CMS_REVALIDATE_SECONDS;

  async function get(
    path: string,
    tag: string,
  ): Promise<CmsRead<unknown>> {
    try {
      const response = await fetchFn(`${baseUrl}${path}`, {
        headers: {
          accept: "application/json",
          // Invalid tokens are ignored by cms-svc, so never surface an error.
          ...(options.previewToken ? { "x-preview-token": options.previewToken } : {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
        ...cmsFetchCache(tag, options.previewToken, revalidate),
      });
      if (!response.ok) return cmsMissing(response.status);
      return cmsFound(await response.json());
    } catch {
      return cmsMissing(0, "NETWORK_ERROR");
    }
  }

  /**
   * The committed demo body for an outage read, or `null` to keep the failure.
   * A preview never substitutes: an admin looking at a draft must be told the
   * service is down, not shown the demo document.
   */
  function demoOnOutage(read: CmsRead<unknown>, demo: () => unknown): unknown | null {
    if (options.previewToken) return null;
    return isOutage(read) ? demo() : null;
  }

  return {
    async getPageSettings(pageKey) {
      // A bad key would become a path segment — refuse before the request.
      if (!isPageKey(pageKey)) return cmsMissing(400, "INVALID_KEY");
      const read = await get(
        `/api/v1/cms/settings/page/${pageKey}`,
        cmsTag.pageSettings(pageKey),
      );
      return parseSettings(read, "settings");
    },

    async getGlobalSettings() {
      const read = await get("/api/v1/cms/settings/global", cmsTag.globalSettings);
      return parseSettings(read, "theme");
    },

    async getNavigation() {
      const read = await get("/api/v1/cms/navigation", cmsTag.navigation);
      return parseSettings(read, "navbar");
    },


    async getSections(pageKey) {
      // A bad key would mint an off-allowlist tag — refuse before the request.
      if (!isPageKey(pageKey)) return cmsMissing(400, "INVALID_KEY");
      const read = await get(
        `/api/v1/cms/sections?pageKey=${encodeURIComponent(pageKey)}`,
        cmsTag.sections(pageKey),
      );
      // Only the home page has committed offline content. A PDP page key must
      // keep its outage: the route builds the product's own fallback sections
      // from the catalog row, and home content on a PDP would be a different
      // page wearing the same layout.
      const raw = read.data ?? (pageKey === DEMO_HOME_KEY
        ? demoOnOutage(read, () => ({
            sections: DEMO_HOME_SECTIONS,
            version: 0,
            state: "published",
          }))
        : null);
      if (raw === null || raw === undefined) return cmsMissing(read.status, read.code);
      // Tolerant parse: validate the outer envelope, then each section.
      // One unknown/invalid section must not blank the page — it is reported
      // in `skipped` so the route can say why, not silently disappear (I-17).
      const envelope = sectionListEnvelopeSchema.safeParse(raw);
      if (!envelope.success) return cmsMissing(read.status, "CONTRACT_MISMATCH");
      const skipped: SectionSkip[] = [];
      const sections = envelope.data.sections.flatMap((raw, index) => {
        const parsed = sectionSchema.safeParse(raw);
        if (!parsed.success) {
          skipped.push({
            index,
            key: typeof raw === "object" && raw !== null && "key" in raw ? String(raw.key) : "",
            reason: parsed.error.issues[0]?.message ?? "invalid section",
          });
          return [];
        }
        return [parsed.data];
      });
      return cmsFound({
        sections,
        version: envelope.data.version,
        // contracts 2.1.0 carries the CMS state; older responses omit it.
        ...(typeof (envelope.data as Record<string, unknown>).state === "string"
          ? { state: (envelope.data as Record<string, unknown>).state as "missing" | "empty" | "published" }
          : {}),
        skipped,
      });
    },

    async getFooter() {
      const read = await get("/api/v1/cms/footer", cmsTag.footer);
      const raw = read.data ?? demoOnOutage(read, () => ({
        footer: DEMO_FOOTER,
        version: 0,
        configured: true,
      }));
      if (raw === null || raw === undefined) return cmsMissing(read.status, read.code);
      const parsed = footerResponseSchema.safeParse(raw);
      return parsed.success
        ? cmsFound(parsed.data)
        : cmsMissing(read.status, "CONTRACT_MISMATCH");
    },

    async listBlogs(query) {
      const params = new URLSearchParams();
      if (query?.category) params.set("category", query.category);
      if (query?.cursor) params.set("cursor", query.cursor);
      if (query?.limit) params.set("limit", String(query.limit));
      const qs = params.toString();
      const path = `/api/v1/cms/blogs${qs ? `?${qs}` : ""}`;
      const read = await get(path, cmsTag.blogs);
      const raw = read.data ?? demoOnOutage(read, () => ({
        data: DEMO_BLOGS,
        nextCursor: null,
      }));
      if (raw === null || raw === undefined) return cmsMissing(read.status, read.code);
      const parsed = blogListResponseSchema.safeParse(raw);
      return parsed.success
        ? cmsFound(parsed.data)
        : cmsMissing(read.status, "CONTRACT_MISMATCH");
    },

    async getBlog(slug) {
      if (!isPageKey(slug)) return cmsMissing(400, "INVALID_KEY");
      const read = await get(
        `/api/v1/cms/blogs/${encodeURIComponent(slug)}`,
        cmsTag.blogs,
      );
      if (read.data !== null) {
        // The controller wraps the post in `{ blog }`; unwrap before parsing.
        const blog =
          typeof read.data === "object" && read.data !== null && "blog" in read.data
            ? (read.data as { blog: unknown }).blog
            : read.data;
        const parsed = blogSchema.safeParse(blog);
        return parsed.success ? cmsFound(parsed.data) : cmsMissing(read.status, "CONTRACT_MISMATCH");
      }
      // Outage: the offline journal answers for its own three slugs. Any other
      // slug is a 404, exactly as a product the showcase lacks is (sf-112).
      if (isOutage(read) && !options.previewToken) {
        const post = demoBlog(slug);
        return post === null ? cmsMissing(404, "NOT_FOUND") : cmsFound(post);
      }
      return cmsMissing(read.status, read.code);
    },

    async getPage(slug) {
      if (!isPageKey(slug)) return cmsMissing(400, "INVALID_KEY");
      const read = await get(
        `/api/v1/cms/pages/${encodeURIComponent(slug)}`,
        cmsTag.pages(slug),
      );
      if (read.data !== null) {
        // The controller wraps the page in `{ page }`; unwrap before parsing.
        const page =
          typeof read.data === "object" && read.data !== null && "page" in read.data
            ? (read.data as { page: unknown }).page
            : read.data;
        const parsed = pageSchema.safeParse(page);
        return parsed.success ? cmsFound(parsed.data) : cmsMissing(read.status, "CONTRACT_MISMATCH");
      }
      // Same rule as getBlog: the offline pages are about/privacy/terms.
      if (isOutage(read) && !options.previewToken) {
        const page = demoPage(slug);
        return page === null ? cmsMissing(404, "NOT_FOUND") : cmsFound(page);
      }
      return cmsMissing(read.status, read.code);
    },
  };
}

/**
 * I-01: validate theme/nav/page-settings through the versioned contracts
 * response schemas instead of `as` casts. A wrong-typed admin value is a
 * CONTRACT_MISMATCH, not a lie the resolver has to defend against.
 */
function parseSettings<T extends { version: number }>(
  read: CmsRead<unknown>,
  key: "settings" | "theme" | "navbar",
): CmsRead<T & { configured?: boolean }> {
  if (read.data === null) return cmsMissing(read.status, read.code);
  const schema =
    key === "settings"
      ? pageSettingsResponseSchema
      : key === "theme"
        ? themeResponseSchema
        : navResponseSchema;
  const parsed = schema.safeParse(read.data);
  if (!parsed.success) return cmsMissing(read.status, "CONTRACT_MISMATCH");
  const envelope = parsed.data as Record<string, unknown>;
  const payloadKey = key === "settings" ? "settings" : key === "theme" ? "theme" : "navbar";
  // Keep the historical shape every caller destructures; `configured` rides
  // alongside. The payload schema already ran as part of the response schema.
  const data = {
    [payloadKey]: envelope[payloadKey],
    version: envelope.version,
    ...(typeof envelope.configured === "boolean" ? { configured: envelope.configured } : {}),
  } as unknown as T & { configured?: boolean };
  return cmsFound(data);
}

export interface SectionSkip {
  index: number;
  key: string;
  reason: string;
}
