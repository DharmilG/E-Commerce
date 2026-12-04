import type { Metadata } from "next";
import { Fraunces, Outfit } from "next/font/google";
import "./globals.css";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/site";
import { fetchThemeSettings } from "@/lib/cms/theme";
import { resolveThemeSettings } from "@/lib/cms/themeSettings";
import { themeToCssVars } from "@/lib/cms/themeVars";
import { resolveComponentGroups, resolvePalette } from "@/lib/theme/palette";
import { paletteToThemeVars } from "@/lib/theme/vars";
import { fetchFooter } from "@/lib/cms/footer";
import { fetchNavSettings } from "@/lib/cms/navigation";
import { resolveNavSettings } from "@/lib/shell/resolveNav";
import CartProvider from "./_components/CartProvider";
import { WishlistProvider } from "./_components/WishlistProvider";
import { CompareProvider } from "./_components/CompareProvider";
import NavbarMount from "./_components/NavbarMount";
import FooterMount from "./_components/FooterMount";
import BreadcrumbMount from "./_components/BreadcrumbMount";
import PageViewTracker from "./_components/PageViewTracker";

const fraunces = Fraunces({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
};

/**
 * Root layout — providers, theme and GLOBAL chrome.
 *
 * The navbar, breadcrumb and footer live above both route groups so they stay
 * mounted when the shopper moves between `(shop)` and `(auth)`. A layout in a
 * route group unmounts on group changes; this one does not. Providers sit here
 * too because NavbarMount reads the cart and wishlist contexts.
 *
 * The chrome is PRERENDERED, not request-fresh: every read below goes through
 * `cmsFetchCache` (`next: { tags, revalidate: 300 }`), so the shell comes from
 * the Data Cache and `POST /api/revalidate` — the cms-svc publish webhook —
 * drops it on the next request. Waiting on a request-scoped signal here (the
 * old `connection()` call) forced every route to re-render its chrome on every
 * hit and blocked the static shell entirely.
 *
 * Every read is also total (stale cache → built-in theme/nav/footer), so a CMS
 * outage paints chrome, not a blank page: `lib/cms/theme.ts`,
 * `lib/shell/resolveNav.ts` and `lib/cms/footer.ts` each own that fallback.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [themeResult, navResult, footerResult] = await Promise.all([
    fetchThemeSettings(),
    fetchNavSettings(),
    fetchFooter(),
  ]);
  const theme = resolveThemeSettings({ settings: themeResult.theme });
  const palette = resolvePalette({ global: themeResult.theme?.palette });
  const groups = resolveComponentGroups({
    palette,
    global: {
      navbar: themeResult.theme?.navbar,
      filterRail: themeResult.theme?.filterRail,
      drawer: themeResult.theme?.drawer,
      marquee: themeResult.theme?.marquee,
      grid: themeResult.theme?.grid,
      productCard: themeResult.theme?.productCard,
    },
  });
  const nav = resolveNavSettings({ settings: navResult.settings, global: null });

  return (
    <html lang="en" className={`${fraunces.variable} ${outfit.variable}`}>
      <body style={{ ...themeToCssVars(theme), ...paletteToThemeVars(palette, groups) }}>
        <CartProvider drawerActions={nav.cart.drawerActions}>
          <WishlistProvider>
            <CompareProvider>
              <NavbarMount nav={nav} />
              <BreadcrumbMount />
              {children}
              <FooterMount footer={footerResult.footer} />
              <PageViewTracker />
            </CompareProvider>
          </WishlistProvider>
        </CartProvider>
      </body>
    </html>
  );
}
