/**
 * Pure resolvers for the storefront config contract. Defaults live here and
 * nowhere else; the stylesheet mirrors them as var() fallbacks.
 */

import { ADMIN_SCREENS, type ScreenDescriptor } from "@/lib/screens/model";

export interface StorefrontConfig {
  version: string;
  theme: Record<string, unknown>;
  navigation: unknown[];
  footer: Record<string, unknown>;
  badges: unknown[];
}

export type ThemeVarMap = Record<string, string>;

export const DEFAULT_THEME_VARS: Readonly<ThemeVarMap> = {
  "--sf-color-primary": "#0b5cad",
  "--sf-color-surface": "#ffffff",
  "--sf-color-ink": "#16263a",
  "--sf-color-muted": "#5b6f86",
  "--sf-color-border": "#d6e2ee",
  "--sf-color-danger": "#b42318",
  "--sf-color-success": "#067647",
  "--sf-radius": "10px",
};

const SAFE_COLOR = /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\([^()]*\)|var\(--[A-Za-z0-9_-]+\))$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Rejecting `url()`/delimiters stops a config payload injecting CSS. */
export function safeColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return SAFE_COLOR.test(trimmed) ? trimmed : null;
}

function firstColor(source: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = safeColor(source[key]);
    if (value !== null) return value;
  }
  return null;
}

export function resolveThemeVars(theme: Record<string, unknown>): ThemeVarMap {
  const colors = isRecord(theme.colors) ? theme.colors : {};
  const pick = (keys: readonly string[], fallbackKey: string): string => {
    const flat = firstColor(theme, keys);
    const nested = firstColor(colors, keys);
    const chosen = flat !== null ? flat : nested;
    return chosen !== null ? chosen : DEFAULT_THEME_VARS[fallbackKey];
  };
  const radiusRaw = theme.radiusPx;
  const parsedRadius = typeof radiusRaw === "number" ? radiusRaw : Number(radiusRaw);
  const radius = Number.isFinite(parsedRadius) ? Math.min(32, Math.max(0, parsedRadius)) : null;
  return {
    "--sf-color-primary": pick(["primaryColor", "primary"], "--sf-color-primary"),
    "--sf-color-surface": pick(["backgroundColor", "surface", "background"], "--sf-color-surface"),
    "--sf-color-ink": pick(["inkColor", "ink", "text"], "--sf-color-ink"),
    "--sf-color-muted": pick(["mutedColor", "muted"], "--sf-color-muted"),
    "--sf-color-border": pick(["borderColor", "border"], "--sf-color-border"),
    "--sf-color-danger": pick(["dangerColor", "danger"], "--sf-color-danger"),
    "--sf-color-success": pick(["successColor", "success"], "--sf-color-success"),
    "--sf-radius": radius === null ? DEFAULT_THEME_VARS["--sf-radius"] : `${radius}px`,
  };
}

export interface AdminNavItem extends ScreenDescriptor {
  label: string;
}

/** Screen structure is fixed; labels are overridable from CMS navigation. */
export function resolveAdminNav(navigation: readonly unknown[]): AdminNavItem[] {
  const byKey = new Map<string, string>();
  for (const item of navigation) {
    if (!isRecord(item)) continue;
    const rawKey = item.key !== undefined ? item.key : item.pageKey;
    if (typeof rawKey !== "string") continue;
    const rawLabel = item.label !== undefined ? item.label : item.title !== undefined ? item.title : item.name;
    if (typeof rawLabel === "string" && rawLabel.length > 0) byKey.set(rawKey, rawLabel);
  }
  return ADMIN_SCREENS.map((screen) => {
    const label = byKey.get(screen.key);
    return label === undefined ? { ...screen } : { ...screen, label };
  });
}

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
  const configured = config.theme.status;
  return {
    version: config.version,
    status: typeof configured === "string" && configured.length > 0 ? configured : "connected",
    links: ADMIN_SCREENS,
  };
}
