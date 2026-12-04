/**
 * Footer read — sf-062
 * (plan §7; `components/shell-cart.md` §5)
 *
 * Cascade: source → in-process stale cache → fallback.
 *
 * sf-116 moved the outage case up a layer. `createCmsClient` now answers a dead
 * cms-svc with the committed demo footer document
 * (`lib/fallback/demoCms.ts`), so this reader only sees `null` for a read that
 * genuinely has no document — the client root owns the outage, this file owns
 * the stale window and the empty document. That split is deliberate: the
 * transport knows what a request is for, and the cascade knows what this
 * process has seen.
 *
 * The stale layer still earns its keep: cms-svc going down after one successful
 * read should cost the site yesterday's footer, not the demo one. The Next
 * Data Cache (`cms:footer`, 300 s) is the cross-deploy layer; this map is the
 * within-process one.
 */

import type { Footer } from "@ecom/contracts";
import { incrementMetric } from "@/lib/metrics/counters";
import { createMemoryCache, type TtlCache } from "./cache";
import { cmsBaseUrl, createCmsClient, type CmsClient } from "./client";

export const FOOTER_CACHE_KEY = "footer";
export const FOOTER_CACHE_TTL_SECONDS = 300;

export interface FooterSource {
  fetchFooter(): Promise<Footer | null>;
}

export interface FetchFooterDeps {
  source?: FooterSource;
  cache?: TtlCache<Footer>;
  cacheTtlSeconds?: number;
}

export interface FooterResult {
  footer: Footer | null;
  stale: boolean;
  fallback: boolean;
}

/** Process-local stale store; survives between requests, resets on deploy. */
const footerCache = createMemoryCache<Footer>();

export function createCmsFooterSource(
  client: CmsClient = createCmsClient({ baseUrl: cmsBaseUrl() }),
): FooterSource {
  return {
    async fetchFooter(): Promise<Footer | null> {
      const response = await client.getFooter();
      return response.data === null ? null : response.data.footer;
    },
  };
}

/**
 * Never rejects. `client.getFooter()` already returns `null` on network,
 * timeout, non-2xx or a body the contracts schema refuses, so the only thing
 * left to catch here is a throwing cache — and a shell that can blank every
 * route in the app does not get to fail because of a map lookup.
 */
export async function fetchFooter(deps: FetchFooterDeps = {}): Promise<FooterResult> {
  const cache = deps.cache ?? footerCache;
  const source = deps.source ?? createCmsFooterSource();

  try {
    const fresh = await source.fetchFooter();
    if (fresh !== null) {
      cache.set(FOOTER_CACHE_KEY, fresh, deps.cacheTtlSeconds ?? FOOTER_CACHE_TTL_SECONDS);
      return { footer: fresh, stale: false, fallback: false };
    }
  } catch {
    // Source failure: fall through to the stale cache.
  }

  try {
    const cached = cache.get(FOOTER_CACHE_KEY);
    if (cached) {
      incrementMetric("cms_stale_reads_total");
      return { footer: cached, stale: true, fallback: false };
    }
  } catch {
    // Ignore — the minimal shell is a better answer than a 500.
  }

  incrementMetric("cms_fallback_reads_total");
  return { footer: null, stale: false, fallback: true };
}
