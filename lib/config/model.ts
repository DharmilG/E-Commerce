/**
 * Pure config model: types, theme-field descriptors and form resolvers.
 *
 * Admin chrome tokens live only in app/globals.css as the static shadcn
 * `neutral` token set; no merchant theme var reaches this app.
 * Rejected: projecting merchant theme vars into this app (a preview namespace
 * would still give a config payload a path to the admin's paint).
 */

import { ADMIN_SCREENS, type ScreenDescriptor } from "@/lib/screens/model";
import type { PreviewMetadata } from "@/lib/storefront/schemas";

export type ThemeVars = Readonly<Record<string, string | number>>;

export interface StorefrontConfig {
  configVersion: string;
  revision: number;
  theme: ThemeVars;
  palette?: Record<string, unknown>;
  navigation: unknown[];
  footer: Record<string, unknown>;
  badges: unknown[];
  preview?: PreviewMetadata;
}

export type ThemeFieldKind = "color" | "css-color" | "number" | "text" | "select" | "toggle";

export interface ThemeFieldSpec {
  key: string;
  label: string;
  kind: ThemeFieldKind;
  cssVar?: string;
  min?: number;
  max?: number;
  options?: readonly string[];
}

export interface ThemeFieldGroup {
  id: string;
  title: string;
  fields: readonly ThemeFieldSpec[];
}

const color = (key: string, label: string, cssVar?: string): ThemeFieldSpec =>
  cssVar === undefined ? { key, label, kind: "color" } : { key, label, kind: "color", cssVar };

const cssColor = (key: string, label: string): ThemeFieldSpec => ({ key, label, kind: "css-color" });

const number = (key: string, label: string, min: number, max: number, cssVar?: string): ThemeFieldSpec =>
  cssVar === undefined ? { key, label, kind: "number", min, max } : { key, label, kind: "number", min, max, cssVar };

const text = (key: string, label: string): ThemeFieldSpec => ({ key, label, kind: "text" });

/** Sparse authored source: empty string is the explicit "inherit" sentinel. */
export const THEME_FIELD_GROUPS: readonly ThemeFieldGroup[] = [
  {
    id: "palette-brand",
    title: "Palette · brand, ink and surfaces",
    fields: [
      color("palette.brand.brand", "Brand"),
      color("palette.brand.brandHover", "Brand hover"),
      color("palette.brand.onBrand", "On brand"),
      color("palette.brand.brandWash", "Brand wash"),
      color("palette.ink.ink", "Ink"),
      color("palette.ink.muted", "Muted ink"),
      color("palette.ink.border", "Border"),
      color("palette.surfaces.surface", "Surface"),
      color("palette.surfaces.surfaceSunken", "Sunken surface"),
      color("palette.surfaces.surfaceRaised", "Raised surface"),
      color("palette.surfaces.imagePlaceholder", "Image placeholder"),
    ],
  },
  {
    id: "palette-sale-status",
    title: "Palette · sale and status",
    fields: [
      color("palette.sale.saleFill", "Sale fill"),
      color("palette.sale.saleText", "Sale text"),
      color("palette.sale.saleWash", "Sale wash"),
      color("palette.sale.onSale", "On sale"),
      color("palette.success.fg", "Success text"),
      color("palette.success.fill", "Success fill"),
      color("palette.success.bg", "Success background"),
      color("palette.success.border", "Success border"),
      color("palette.warning.fg", "Warning text"),
      color("palette.warning.fill", "Warning fill"),
      color("palette.warning.bg", "Warning background"),
      color("palette.warning.border", "Warning border"),
      color("palette.error.fg", "Error text"),
      color("palette.error.fill", "Error fill"),
      color("palette.error.bg", "Error background"),
      color("palette.error.border", "Error border"),
    ],
  },
  {
    id: "palette-navbar-footer",
    title: "Palette · navbar and footer",
    fields: [
      color("palette.navbar.bg", "Navbar background"),
      color("palette.navbar.text", "Navbar text"),
      color("palette.navbar.hover", "Navbar hover"),
      color("palette.navbar.badgeBg", "Navbar badge background"),
      color("palette.navbar.badgeText", "Navbar badge text"),
      color("palette.navbar.announceBg", "Announcement background"),
      color("palette.navbar.announceText", "Announcement text"),
      color("palette.footer.bg", "Footer background"),
      color("palette.footer.text", "Footer text"),
      color("palette.footer.link", "Footer link"),
      color("palette.footer.hover", "Footer hover"),
    ],
  },
  {
    id: "palette-scrim-state",
    title: "Palette · scrim and interaction state",
    fields: [
      cssColor("palette.scrim.soft", "Scrim soft"),
      cssColor("palette.scrim.panel", "Scrim panel"),
      cssColor("palette.scrim.strong", "Scrim strong"),
      color("palette.state.focusOutline", "Focus outline"),
      color("palette.state.focusHalo", "Focus halo"),
      color("palette.state.disabledBg", "Disabled background"),
      color("palette.state.disabledText", "Disabled text"),
      color("palette.state.disabledBorder", "Disabled border"),
    ],
  },
  {
    id: "palette-radii-type",
    title: "Palette · radii and typography",
    fields: [
      number("palette.radii.radiusButton", "Button radius", 0, 24),
      number("palette.radii.radiusCard", "Card radius", 0, 24),
      number("palette.radii.radiusSm", "Small radius", 0, 8),
      number("palette.radii.radiusMd", "Medium radius", 0, 16),
      text("palette.type.fontSans", "Body font stack"),
      text("palette.type.fontDisplay", "Display font stack"),
      number("palette.type.fsDisplay1", "Display 1 size", 24, 96),
      number("palette.type.fsDisplay2", "Display 2 size", 20, 72),
      number("palette.type.fsDisplay3", "Display 3 size", 16, 56),
      number("palette.type.fsBody", "Body size", 12, 20),
      number("palette.type.fsCaption", "Caption size", 10, 16),
    ],
  },
  {
    id: "component-navbar",
    title: "Component · navbar paint and height",
    fields: [
      number("navbar.height", "Navbar height", 48, 96),
      color("navbar.bg", "Background", "--nb-bg"),
      color("navbar.text", "Text", "--nb-text"),
      color("navbar.hover", "Hover", "--nb-hover"),
      color("navbar.badgeBg", "Badge background"),
      color("navbar.badgeText", "Badge text"),
      color("navbar.announceBg", "Announcement background"),
      color("navbar.announceText", "Announcement text"),
    ],
  },
  {
    id: "component-filter-rail",
    title: "Component · filter rail",
    fields: [
      color("filterRail.bg", "Rail background"),
      color("filterRail.border", "Rail border"),
      color("filterRail.title", "Title"),
      color("filterRail.label", "Label"),
      number("filterRail.gap", "Gap", 0, 40),
      number("filterRail.pad", "Padding", 0, 40),
      number("filterRail.radius", "Radius", 0, 24),
      number("filterRail.actionGap", "Action gap", 0, 24),
      number("filterRail.maxHeight", "Max height", 120, 800),
      number("filterRail.headGap", "Heading gap", 0, 24),
      number("filterRail.titleSize", "Title size", 12, 28),
      number("filterRail.innerGap", "Inner gap", 0, 24),
      number("filterRail.labelSize", "Label size", 10, 20),
      number("filterRail.priceGap", "Price gap", 0, 24),
      number("filterRail.tagGap", "Tag gap", 0, 20),
      number("filterRail.tagMax", "Tag max width", 60, 400),
    ],
  },
  {
    id: "component-drawer",
    title: "Component · drawer",
    fields: [
      color("drawer.bg", "Background"),
      color("drawer.text", "Text"),
      color("drawer.borderColor", "Border"),
      cssColor("drawer.overlayColor", "Overlay"),
      number("drawer.width", "Width", 280, 480),
      number("drawer.durationMs", "Duration (ms)", 100, 600),
      { key: "drawer.motion", label: "Motion", kind: "select", options: ["slide", "fade", "none"] },
    ],
  },
  {
    id: "component-marquee-grid",
    title: "Component · marquee and grid",
    fields: [
      number("marquee.speed", "Marquee speed", 20, 200),
      { key: "marquee.direction", label: "Marquee direction", kind: "select", options: ["left", "right"] },
      { key: "marquee.pauseOnHover", label: "Pause on hover", kind: "toggle" },
      number("grid.gap", "Grid gap", 0, 48),
    ],
  },
  {
    id: "component-product-card",
    title: "Component · product-card CTA paints",
    fields: [
      color("productCard.ctaBg", "CTA background", "--pc-cta-bg"),
      color("productCard.ctaTextColor", "CTA text", "--pc-cta-text"),
      color("productCard.ctaBorderColor", "CTA border", "--pc-cta-border"),
    ],
  },
];

export const THEME_FIELDS: readonly ThemeFieldSpec[] = THEME_FIELD_GROUPS.flatMap((group) => group.fields);

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const CSS_FUNCTION_COLOR = /^(?:rgb|hsl)a?\(\s*[0-9.,%\s]+\)$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Rejecting `url()`/delimiters stops a config payload injecting CSS. */
export function safeColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return HEX_COLOR.test(trimmed) || CSS_FUNCTION_COLOR.test(trimmed) || /^var\(--[A-Za-z0-9_-]+\)$/.test(trimmed)
    ? trimmed
    : null;
}

function nestedValue(source: unknown, path: readonly string[]): unknown {
  let current: unknown = source;
  for (const part of path) {
    if (!isRecord(current)) return undefined;
    current = current[part];
  }
  return current;
}

function displayValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

/**
 * Palette fields read the authored palette; component groups read back the
 * resolved CSS vars because the config envelope carries their paint as vars.
 */
export function readThemeDraft(config: StorefrontConfig): Record<string, string> {
  const draft: Record<string, string> = {};
  for (const field of THEME_FIELDS) {
    const parts = field.key.split(".");
    if (parts[0] === "palette") {
      draft[field.key] = displayValue(nestedValue(config.palette, parts.slice(1)));
      continue;
    }
    const resolved = field.cssVar === undefined ? undefined : config.theme[field.cssVar];
    draft[field.key] = displayValue(resolved);
  }
  return draft;
}

function assignNested(target: Record<string, unknown>, path: readonly string[], value: unknown): void {
  let current = target;
  for (let index = 0; index < path.length - 1; index += 1) {
    const part = path[index];
    if (!isRecord(current[part])) current[part] = {};
    current = current[part] as Record<string, unknown>;
  }
  current[path[path.length - 1]] = value;
}

/**
 * Only changed fields are written; clearing a previously stored field writes
 * "" so the CMS keeps the inherit sentinel instead of retaining its old value.
 */
export function buildThemePayload(
  draft: Readonly<Record<string, string>>,
  base: Readonly<Record<string, string>> = {},
): Record<string, unknown> {
  const theme: Record<string, unknown> = {};
  for (const field of THEME_FIELDS) {
    const raw = draft[field.key] !== undefined ? draft[field.key].trim() : "";
    const previous = base[field.key] !== undefined ? base[field.key] : "";
    if (raw === previous) continue;
    let value: unknown = raw;
    if (field.kind === "number") value = Number(raw);
    if (field.kind === "toggle") value = raw === "true";
    assignNested(theme, field.key.split("."), value);
  }
  return theme;
}

export function validateThemeDraft(draft: Readonly<Record<string, string>>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of THEME_FIELDS) {
    const raw = draft[field.key] !== undefined ? draft[field.key].trim() : "";
    if (raw === "") continue;
    if (field.kind === "color" || field.kind === "css-color") {
      const allowed = field.kind === "color"
        ? HEX_COLOR.test(raw)
        : CSS_FUNCTION_COLOR.test(raw) || HEX_COLOR.test(raw) || raw === "transparent";
      if (!allowed) errors[field.key] = `${field.label} must be a valid colour`;
      continue;
    }
    if (field.kind === "number") {
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || (field.min !== undefined && parsed < field.min) || (field.max !== undefined && parsed > field.max)) {
        errors[field.key] = `${field.label} must be a whole number between ${field.min} and ${field.max}`;
      }
      continue;
    }
    if (field.kind === "select" && field.options !== undefined && !field.options.some((option) => option === raw)) {
      errors[field.key] = `${field.label} must be one of ${field.options.join(", ")}`;
      continue;
    }
    if (field.kind === "text" && (raw.length > 120 || /[;{}<>]|url\s*\(/i.test(raw))) {
      errors[field.key] = `${field.label} must be a plain font stack`;
    }
  }
  return errors;
}

export function isEmptyThemeConfig(config: StorefrontConfig): boolean {
  return Object.keys(config.theme).length === 0 && Object.keys(config.palette ?? {}).length === 0;
}

/** Screen structure and labels are fixed admin chrome, never CMS-authored. */
export type AdminNavItem = ScreenDescriptor;

export const ADMIN_NAV: readonly AdminNavItem[] = ADMIN_SCREENS;

export function resolvePageKeys(config: StorefrontConfig): string[] {
  const keys: string[] = [];
  for (const item of config.navigation) {
    if (!isRecord(item)) continue;
    const key = item.pageKey !== undefined ? item.pageKey : item.key;
    if (typeof key === "string" && key.length > 0 && !keys.some((existing) => existing === key)) {
      keys.push(key);
    }
  }
  return keys;
}

export interface DashboardModel {
  version: string;
  status: string;
  links: readonly ScreenDescriptor[];
}

export function resolveDashboard(config: StorefrontConfig): DashboardModel {
  return {
    version: config.configVersion,
    status: "connected",
    links: ADMIN_SCREENS,
  };
}
