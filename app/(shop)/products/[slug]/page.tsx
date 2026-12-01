import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import ErrorState from "@/components/ui/ErrorState";
import PdpSections from "../../_components/PdpSections";
import { previewTokenFromPage, type PageSearchParams } from "@/lib/admin/guard";
import { catalogClient } from "@/lib/catalog/client";
import { cmsBaseUrl, createCmsClient } from "@/lib/cms/client";
import { fetchThemeSettings } from "@/lib/cms/theme";
import { resolveThemeSettings, toBadgeTones } from "@/lib/cms/themeSettings";
import { GALLERY_MAX_IMAGES, toGalleryImages } from "@/lib/commerce/gallery";
import { buildProductJsonLd } from "@/lib/commerce/jsonLd";
import { resolvePhotoSettings } from "@/lib/commerce/photoSettings";
import { buildPdpFallbackSections, pdpPageKey, summarizePdpReviews } from "@/lib/sections/pdp";
import { resolveSections } from "@/lib/sections/resolveSections";
import type { SectionViewModel } from "@/lib/sections/viewModels";
import PurchasePanel from "../../_components/PurchasePanel";
import RecentlyViewed from "../../_components/RecentlyViewed";

/**
 * `/products/[slug]` — the PDP (plan §8: static ISR 60; A3.*).
 *
 * Rendered from catalog-svc in the RSC (decision 5: SEO, one canonical bare
 * slug), then handed to one client island (`PurchasePanel`) for the interactive
 * buy box. The rest of the page — description, attributes, CMS sections,
 * recently viewed, related — is static markup, so a shopper with JS off still reads the product.
 *
 * sf-096: `searchParams` makes only the CMS section read preview-aware at
 * request time; the catalog read keeps its 60 s ISR ceiling.
 */

export const revalidate = 60;

async function loadProduct(slug: string) {
  return catalogClient().getProduct(slug);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadProduct(slug);
  // sf-110: while the catalogue is offline the showcase carries seven products,
  // so `data === null` is the offline form of "no such product" — a real 404.
  if (!result.ok || result.data === null || result.data.status !== "active") {
    return { title: "Product not found" };
  }

  const product = result.data;
  return {
    title: product.name,
    description: product.shortDescription ?? undefined,
    alternates: { canonical: `/products/${encodeURIComponent(slug)}` },
    openGraph: {
      title: product.name,
      ...(product.shortDescription ? { description: product.shortDescription } : {}),
      ...(product.images[0]?.url ? { images: [product.images[0].url] } : {}),
    },
  };
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<PageSearchParams>;
}) {
  const { slug } = await params;
  const result = await loadProduct(slug);

  if (!result.ok) {
    if (result.kind === "not-found") notFound();
    return (
      <>
        <ErrorState
          title="This product is temporarily unavailable"
          body="We could not reach the catalog. Please try again shortly."
        />
      </>
    );
  }

  const product = result.data;

  // Inactive or draft products must return 404. A null row means the offline
  // showcase does not carry this slug, which is also a 404: never substitute a
  // different product for the one the shopper asked for.
  if (product === null || product.status !== "active") {
    notFound();
  }

  const displayed = product.effectivePrice ?? product.price;

  // Per-product CMS sections, keyed by product id (never slug). The
  // `pdp-default` blueprint is materialized into this page by the admin
  // clone endpoint; it is never read here.
  const pageKey = pdpPageKey(product.id);
  // sf-096: the token is consumed here, on the server, and never handed to the
  // PdpSections island. Preview sections read no-store (lib/cms/cachePolicy.ts).
  const [query, requestHeaders] = await Promise.all([searchParams, headers()]);
  const previewToken = previewTokenFromPage(requestHeaders, query);
  const [cmsRead, themeResult] = await Promise.all([
    pageKey
      ? createCmsClient({ baseUrl: cmsBaseUrl(), previewToken }).getSections(pageKey)
      : Promise.resolve(null),
    fetchThemeSettings(),
  ]);
  const cmsSectionsResponse = cmsRead?.data ?? null;

  let resolvedSections: SectionViewModel[];
  if (!pageKey) {
    // A product id that cannot form a valid page key has no sections; this
    // is not an outage, so the fallback must not be built.
    console.warn(`[pdp] product "${product.id}" cannot form a pdp page key`);
    resolvedSections = [];
  } else if (cmsSectionsResponse === null) {
    // CMS outage only. An empty successful response renders no sections.
    console.warn(`[pdp] cms unavailable for "${pageKey}"; using fallback sections`);
    resolvedSections = await resolveSections(
      buildPdpFallbackSections(product),
      undefined,
      { product },
    );
  } else {
    resolvedSections = await resolveSections(cmsSectionsResponse.sections, undefined, {
      product,
    });
    if (resolvedSections.length === 0) {
      console.warn(`[pdp] no sections rendered for "${pageKey}" (${cmsSectionsResponse.sections.length} in cms)`);
    }
  }

  const reviewSummary = summarizePdpReviews(resolvedSections);
  const theme = resolveThemeSettings({ settings: themeResult.theme });
  const cardTheme = theme.productCard;
  // Product > section > global. The product bag comes from catalog; the CMS
  // section layer is currently absent (no photo knobs on PDP section settings
  // yet), so the two real layers are product and the resolved theme global.
  const photoSettings = resolvePhotoSettings(
    [(product.photoSettings ?? {}) as Record<string, unknown>],
    theme.photoSettings,
  );

  const jsonLd = buildProductJsonLd(product);

  return (
    <>

      <PurchasePanel
        productId={product.id}
        name={product.name}
        images={toGalleryImages(product.images, product.name).slice(0, GALLERY_MAX_IMAGES)}
        options={product.options}
        variants={product.variants}
        price={displayed}
        compareAt={product.compareAtPrice}
        stock={product.stock}
        rating={reviewSummary.rating}
        ratingCount={reviewSummary.count}
        photoSettings={photoSettings}
        cartDisabled={result.fallback === true}
      />

      {resolvedSections.length > 0 ? (
        <PdpSections
          models={resolvedSections}
          columns={{
            desktop: cardTheme.colsDesktop,
            tablet: cardTheme.colsTablet,
            phone: cardTheme.colsPhone,
          }}
          themeFallback={cardTheme}
          tones={toBadgeTones(theme)}
        />
      ) : null}

      <RecentlyViewed
        excludeSlug={product.slug}
        columns={{
          desktop: cardTheme.colsDesktop,
          tablet: cardTheme.colsTablet,
          phone: cardTheme.colsPhone,
        }}
        themeFallback={cardTheme}
        tones={toBadgeTones(theme)}
      />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
    </>
  );
}
