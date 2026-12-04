/**
 * Pure presentation model for the Theme Studio. It derives controls and
 * pairings from the canonical THEME_FIELD_GROUPS without changing field keys,
 * so buildThemePayload/readThemeDraft and the BFF write path stay untouched.
 */

import { THEME_FIELD_GROUPS, type ThemeFieldSpec } from "@/lib/config/model";

export type StudioTab = "palette" | "shape" | "components" | "advanced";

export type StudioControl =
  | "swatch"
  | "slider"
  | "select"
  | "switch"
  | "text"
  | "textarea";

export const STUDIO_TABS: readonly { id: StudioTab; label: string; description: string }[] = [
  { id: "palette", label: "Palette", description: "Brand, ink, surfaces and status colours" },
  { id: "shape", label: "Shape & type", description: "Radii, spacing, fonts and type scale" },
  { id: "components", label: "Components", description: "Navbar, filters, drawer and product cards" },
  { id: "advanced", label: "Advanced", description: "Inspect and import the raw draft" },
];

const TAB_GROUP_IDS: Readonly<Record<Exclude<StudioTab, "advanced">, readonly string[]>> = {
  palette: ["palette-brand", "palette-sale-status", "palette-navbar-footer", "palette-scrim-state"],
  shape: ["palette-radii-type"],
  components: ["component-navbar", "component-filter-rail", "component-drawer", "component-marquee-grid", "component-product-card"],
};

export function groupsForTab(tab: StudioTab): typeof THEME_FIELD_GROUPS {
  if (tab === "advanced") return [];
  const ids = TAB_GROUP_IDS[tab];
  return THEME_FIELD_GROUPS.filter((group) => ids.includes(group.id));
}

export function controlFor(field: ThemeFieldSpec): StudioControl {
  if (field.kind === "color" || field.kind === "css-color") return "swatch";
  if (field.kind === "number") return "slider";
  if (field.kind === "select") return "select";
  if (field.kind === "toggle") return "switch";
  return "text";
}

export const FIELD_PAIRINGS: Readonly<Record<string, string>> = {
  "palette.brand.onBrand": "palette.brand.brand",
  "palette.ink.ink": "palette.surfaces.surface",
  "palette.ink.muted": "palette.surfaces.surface",
  "palette.sale.saleText": "palette.sale.saleFill",
  "palette.sale.onSale": "palette.sale.saleFill",
};

/** Keys whose value differs from the published draft. */
export function changedKeys(
  draft: Readonly<Record<string, string>>,
  base: Readonly<Record<string, string>>,
): string[] {
  return Object.keys(draft).filter((key) => (draft[key] ?? "") !== (base[key] ?? ""));
}

type RGB = readonly [number, number, number];

export function parseColor(value: string | undefined): RGB | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(trimmed);
  if (hex !== null) {
    const raw = hex[1];
    const parts = raw.length === 3
      ? raw.split("").map((char) => char + char)
      : [raw.slice(0, 2), raw.slice(2, 4), raw.slice(4, 6)];
    return parts.map((part) => parseInt(part, 16)) as unknown as RGB;
  }
  const rgb = /^rgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})/i.exec(trimmed);
  if (rgb !== null) {
    const values = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    return values.every((n) => n >= 0 && n <= 255) ? (values as unknown as RGB) : null;
  }
  return null;
}

function luminance([r, g, b]: RGB): number {
  const channel = (value: number): number => {
    const x = value / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2.1 contrast ratio; null when either colour cannot be parsed. */
export function contrastRatio(foreground: string | undefined, background: string | undefined): number | null {
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  if (fg === null || bg === null) return null;
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function contrastLabel(ratio: number | null): { text: string; pass: boolean } | null {
  if (ratio === null) return null;
  return { text: `${ratio.toFixed(1)}:1`, pass: ratio >= 4.5 };
}

export function swatchValue(value: string | undefined): string {
  const parsed = parseColor(value);
  if (parsed === null) return "#000000";
  return `#${parsed.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}
