/**
 * Pure navigation-editor model: draft shapes, defaults, safe href helpers and
 * payload builders. No React, no fetch, no framework imports.
 *
 * Contracts 2.2.0 groups live at `navbar.shared.links.items[i].groups`. The
 * editor keeps string drafts so every input stays controlled, and converts to
 * the strict contract shape only when it builds a save payload.
 */

import {
  megaMenuGroupSchema,
  navHrefSchema,
  navImageRefSchema,
  type MegaMenuGroupPayload,
  type MegaMenuLinkItemPayload,
  type MegaMenuPromoPayload,
  type NavSettingsDocument,
} from "@/lib/storefront/schemas";

export const NAVIGATION_PATH = "/api/admin/config/navigation";
export const MAX_GROUPS = 6;
export const MAX_ITEMS = 12;
export const MIN_COLUMNS = 1;
export const MAX_COLUMNS = 4;

export interface NavItemDraft {
  id: string;
  label: string;
  href: string;
  description: string;
  badge: string;
}

export interface NavGroupDraft {
  id: string;
  title: string;
  columns: string;
  promoEnabled: boolean;
  promoTitle: string;
  promoHref: string;
  promoDescription: string;
  promoImageUrl: string;
  promoBadge: string;
  items: NavItemDraft[];
}

export interface NavLinkOption {
  label: string;
  href: string;
}

// CMS groups carry no ids, so React keys need local ones. A counter keeps them
// unique across add/duplicate/remove without touching the saved payload.
let sequence = 0;
function localId(prefix: string): string {
  sequence += 1;
  return `${prefix}-${sequence}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function linksOf(document: NavSettingsDocument): Record<string, unknown>[] {
  const shared = document.shared;
  if (!isRecord(shared) || !isRecord(shared.links) || !Array.isArray(shared.links.items)) return [];
  return shared.links.items.filter(isRecord);
}

export function linkOptions(document: NavSettingsDocument): NavLinkOption[] {
  return linksOf(document).map((link, index) => ({
    label: typeof link.label === "string" && link.label.length > 0 ? link.label : `Link ${index + 1}`,
    href: typeof link.href === "string" ? link.href : "",
  }));
}

/** Internal paths only: the href picker never offers a scheme or a second slash. */
export function isSafeInternalHref(value: string): boolean {
  return (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    !/[\u0000-\u001f]/.test(value)
  );
}

/** Contract href rule plus backslash/control-char hardening for typed input. */
export function isSafeNavHref(value: string): boolean {
  return (
    navHrefSchema.safeParse(value).success &&
    !value.includes("\\") &&
    !/[\u0000-\u001f]/.test(value)
  );
}

export function internalHrefOptions(document: NavSettingsDocument): string[] {
  const found = new Set<string>();
  for (const link of linksOf(document)) {
    if (typeof link.href === "string" && isSafeInternalHref(link.href)) found.add(link.href);
    if (!Array.isArray(link.groups)) continue;
    // Read hrefs field-by-field: one unsafe item must not hide the safe
    // suggestions in the rest of the group.
    for (const group of link.groups) {
      if (!isRecord(group) || !Array.isArray(group.items)) continue;
      for (const item of group.items) {
        if (isRecord(item) && typeof item.href === "string" && isSafeInternalHref(item.href)) {
          found.add(item.href);
        }
      }
      const promo = group.promo;
      if (isRecord(promo) && typeof promo.href === "string" && isSafeInternalHref(promo.href)) {
        found.add(promo.href);
      }
    }
  }
  return [...found].sort();
}

// Optional CMS fields become empty strings so every draft input is controlled.
function display(value: string | undefined): string {
  return value === undefined ? "" : value;
}

export function readGroups(document: NavSettingsDocument, linkIndex: number): NavGroupDraft[] {
  const link = linksOf(document)[linkIndex];
  if (link === undefined || !Array.isArray(link.groups)) return [];
  // The BFF already parsed this document with navigationResponseSchema, so a
  // parse here only narrows the type — it is not a second policy decision.
  const groups = megaMenuGroupSchema.array().parse(link.groups);
  return groups.map((group, groupIndex) => ({
    id: localId(`g${groupIndex}`),
    title: group.title,
    columns: display(group.columns === undefined ? undefined : String(group.columns)),
    promoEnabled: group.promo !== undefined,
    promoTitle: display(group.promo?.title),
    promoHref: display(group.promo?.href),
    promoDescription: display(group.promo?.description),
    promoImageUrl: display(group.promo?.imageUrl),
    promoBadge: display(group.promo?.badge?.text),
    items: group.items.map((item, itemIndex) => ({
      id: localId(`i${groupIndex}-${itemIndex}`),
      label: item.label,
      href: item.href,
      description: display(item.description),
      badge: display(item.badge?.text),
    })),
  }));
}

export function newItem(): NavItemDraft {
  return { id: localId("i"), label: "", href: "", description: "", badge: "" };
}

export function newGroup(): NavGroupDraft {
  return {
    id: localId("g"),
    title: "",
    columns: "",
    promoEnabled: false,
    promoTitle: "",
    promoHref: "",
    promoDescription: "",
    promoImageUrl: "",
    promoBadge: "",
    items: [newItem()],
  };
}

export function addGroup(groups: readonly NavGroupDraft[]): NavGroupDraft[] {
  return groups.length >= MAX_GROUPS ? [...groups] : [...groups, newGroup()];
}

export function removeGroup(groups: readonly NavGroupDraft[], index: number): NavGroupDraft[] {
  return groups.filter((_group, position) => position !== index);
}

export function duplicateGroup(groups: readonly NavGroupDraft[], index: number): NavGroupDraft[] {
  const source = groups[index];
  if (source === undefined || groups.length >= MAX_GROUPS) return [...groups];
  const copy: NavGroupDraft = {
    ...source,
    id: localId("g"),
    items: source.items.map((item) => ({ ...item, id: localId("i") })),
  };
  const next = [...groups];
  next.splice(index + 1, 0, copy);
  return next;
}

export function moveGroup(
  groups: readonly NavGroupDraft[],
  index: number,
  delta: -1 | 1,
): NavGroupDraft[] {
  const target = index + delta;
  if (target < 0 || target >= groups.length) return [...groups];
  const next = [...groups];
  const current = next[index];
  const other = next[target];
  if (current === undefined || other === undefined) return next;
  next[index] = other;
  next[target] = current;
  return next;
}

export function updateGroup(
  groups: readonly NavGroupDraft[],
  index: number,
  patch: Partial<NavGroupDraft>,
): NavGroupDraft[] {
  return groups.map((group, position) => (position === index ? { ...group, ...patch } : group));
}

export function addItem(groups: readonly NavGroupDraft[], groupIndex: number): NavGroupDraft[] {
  const group = groups[groupIndex];
  if (group === undefined || group.items.length >= MAX_ITEMS) return [...groups];
  return updateGroup(groups, groupIndex, { items: [...group.items, newItem()] });
}

export function removeItem(
  groups: readonly NavGroupDraft[],
  groupIndex: number,
  itemIndex: number,
): NavGroupDraft[] {
  const group = groups[groupIndex];
  if (group === undefined) return [...groups];
  const items = group.items.filter((_item, position) => position !== itemIndex);
  return updateGroup(groups, groupIndex, { items });
}

export function updateItem(
  groups: readonly NavGroupDraft[],
  groupIndex: number,
  itemIndex: number,
  patch: Partial<NavItemDraft>,
): NavGroupDraft[] {
  const group = groups[groupIndex];
  if (group === undefined) return [...groups];
  const items = group.items.map((item, position) =>
    position === itemIndex ? { ...item, ...patch } : item,
  );
  return updateGroup(groups, groupIndex, { items });
}

export function validateGroups(groups: readonly NavGroupDraft[]): Record<string, string> {
  const errors: Record<string, string> = {};
  if (groups.length > MAX_GROUPS) errors.groups = `At most ${MAX_GROUPS} groups are allowed`;

  groups.forEach((group, groupIndex) => {
    const prefix = `groups.${groupIndex}`;
    const title = group.title.trim();
    if (title.length < 1 || title.length > 64) {
      errors[`${prefix}.title`] = "Title must be between 1 and 64 characters";
    }
    const columns = group.columns.trim();
    const parsedColumns = Number(columns);
    if (
      columns !== "" &&
      (!Number.isInteger(parsedColumns) ||
        parsedColumns < MIN_COLUMNS ||
        parsedColumns > MAX_COLUMNS)
    ) {
      errors[`${prefix}.columns`] =
        `Columns must be a whole number from ${MIN_COLUMNS} to ${MAX_COLUMNS}`;
    }
    if (group.items.length < 1 || group.items.length > MAX_ITEMS) {
      errors[`${prefix}.items`] = `Each group needs between 1 and ${MAX_ITEMS} items`;
    }

    group.items.forEach((item, itemIndex) => {
      const itemPrefix = `${prefix}.items.${itemIndex}`;
      const label = item.label.trim();
      if (label.length < 1 || label.length > 64) {
        errors[`${itemPrefix}.label`] = "Label must be between 1 and 64 characters";
      }
      if (!isSafeNavHref(item.href.trim())) {
        errors[`${itemPrefix}.href`] =
          "Use an internal path starting with / or an http(s) URL; // and javascript: are rejected";
      }
      if (item.description.length > 200) {
        errors[`${itemPrefix}.description`] = "Description must be at most 200 characters";
      }
      if (item.badge.trim().length > 24) {
        errors[`${itemPrefix}.badge`] = "Badge must be at most 24 characters";
      }
    });

    if (!group.promoEnabled) return;
    const promoPrefix = `${prefix}.promo`;
    const promoTitle = group.promoTitle.trim();
    if (promoTitle.length < 1 || promoTitle.length > 80) {
      errors[`${promoPrefix}.title`] = "Promo title must be between 1 and 80 characters";
    }
    if (!isSafeNavHref(group.promoHref.trim())) {
      errors[`${promoPrefix}.href`] =
        "Use an internal path starting with / or an http(s) URL; // and javascript: are rejected";
    }
    if (group.promoDescription.length > 200) {
      errors[`${promoPrefix}.description`] = "Promo description must be at most 200 characters";
    }
    const imageUrl = group.promoImageUrl.trim();
    if (imageUrl !== "" && !navImageRefSchema.safeParse(imageUrl).success) {
      errors[`${promoPrefix}.imageUrl`] = "Promo image must be a media key or URL";
    }
    if (group.promoBadge.trim().length > 24) {
      errors[`${promoPrefix}.badge`] = "Promo badge must be at most 24 characters";
    }
  });

  return errors;
}

export function buildGroupsPayload(groups: readonly NavGroupDraft[]): MegaMenuGroupPayload[] {
  return groups.map((group) => {
    const items: MegaMenuLinkItemPayload[] = group.items.map((item) => {
      const built: MegaMenuLinkItemPayload = { label: item.label.trim(), href: item.href.trim() };
      const description = item.description.trim();
      const badge = item.badge.trim();
      if (description !== "") built.description = description;
      if (badge !== "") built.badge = { text: badge };
      return built;
    });
    const built: MegaMenuGroupPayload = { title: group.title.trim(), items };
    const columns = group.columns.trim();
    if (columns !== "") built.columns = Number(columns);
    if (group.promoEnabled) {
      const promo: MegaMenuPromoPayload = {
        title: group.promoTitle.trim(),
        href: group.promoHref.trim(),
      };
      const description = group.promoDescription.trim();
      const imageUrl = group.promoImageUrl.trim();
      const badge = group.promoBadge.trim();
      if (description !== "") promo.description = description;
      if (imageUrl !== "") promo.imageUrl = imageUrl;
      if (badge !== "") promo.badge = { text: badge };
      built.promo = promo;
    }
    return built;
  });
}

/**
 * Spread every level so CMS-only nav fields and untouched links survive the
 * write-back. Rejected: replacing `shared` wholesale, which would drop fields
 * this screen never renders.
 */
export function applyGroupsToDocument(
  document: NavSettingsDocument,
  linkIndex: number,
  groups: readonly MegaMenuGroupPayload[],
): NavSettingsDocument {
  if (linkIndex < 0) return document;
  const next: Record<string, unknown> = { ...document };
  const sharedRaw = next.shared;
  if (!isRecord(sharedRaw)) return next as NavSettingsDocument;
  const shared: Record<string, unknown> = { ...sharedRaw };
  const linksRaw = shared.links;
  if (!isRecord(linksRaw)) return next as NavSettingsDocument;
  const links: Record<string, unknown> = { ...linksRaw };
  const items = Array.isArray(links.items)
    ? links.items.map((item, index) =>
        index === linkIndex && isRecord(item) ? { ...item, groups: [...groups] } : item,
      )
    : [];
  links.items = items;
  shared.links = links;
  next.shared = shared;
  return next as NavSettingsDocument;
}
