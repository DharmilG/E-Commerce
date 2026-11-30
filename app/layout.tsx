import type { Metadata } from "next";
import { Fraunces, Outfit } from "next/font/google";
import { connection } from "next/server";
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
 * Every CMS read here is total (stale cache → demo theme/nav/footer), so a
 * service outage cannot blank every route. `connection()` keeps the chrome
 * request-fresh instead of freezing it into each route at build time.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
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
