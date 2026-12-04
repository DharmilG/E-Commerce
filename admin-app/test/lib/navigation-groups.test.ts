import { describe, expect, it } from "vitest";
import {
  MAX_GROUPS,
  MAX_ITEMS,
  addGroup,
  addItem,
  applyGroupsToDocument,
  buildGroupsPayload,
  duplicateGroup,
  internalHrefOptions,
  isSafeInternalHref,
  isSafeNavHref,
  linkOptions,
  moveGroup,
  newGroup,
  readGroups,
  removeGroup,
  removeItem,
  updateItem,
  validateGroups,
  type NavGroupDraft,
  type NavItemDraft,
} from "@/lib/navigation/model";
import {
  extractNavigationWrite,
  megaMenuGroupSchema,
  navSettingsSchema,
  navigationResponseSchema,
  type MegaMenuGroupPayload,
  type NavSettingsDocument,
} from "@/lib/storefront/schemas";

function draftItem(overrides: Partial<NavItemDraft> = {}): NavItemDraft {
  return {
    id: "item-1",
    label: "Dresses",
    href: "/women/dresses",
    description: "New season",
    badge: "New",
    ...overrides,
  };
}

function draftGroup(overrides: Partial<NavGroupDraft> = {}): NavGroupDraft {
  return {
    id: "group-1",
    title: "Women",
    columns: "2",
    promoEnabled: false,
    promoTitle: "",
    promoHref: "",
    promoDescription: "",
    promoImageUrl: "",
    promoBadge: "",
    items: [draftItem()],
    ...overrides,
  };
}

function documentWith(groups: readonly MegaMenuGroupPayload[]): NavSettingsDocument {
  return {
    shared: {
      links: {
        items: [
          { kind: "custom", label: "Shop", href: "/shop", groups: [...groups] },
          { kind: "custom", label: "Journal", href: "/journal" },
        ],
      },
      regions: { links: true },
    },
    versionMark: "keep-me",
  };
}

describe("navigation group contracts", () => {
  it("builds a group payload that satisfies the 2.2.0 group schema", () => {
    const payload = buildGroupsPayload([draftGroup()])[0];
    expect(megaMenuGroupSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      title: "Women",
      columns: 2,
      items: [
        {
          label: "Dresses",
          href: "/women/dresses",
          description: "New season",
          badge: { text: "New" },
        },
      ],
    });
  });

  it("omits blank optionals instead of writing empty CMS fields", () => {
    const payload = buildGroupsPayload([
      draftGroup({
        columns: "",
        promoEnabled: false,
        items: [draftItem({ description: "", badge: "" })],
      }),
    ])[0];
    expect(payload).toEqual({
      title: "Women",
      items: [{ label: "Dresses", href: "/women/dresses" }],
    });
    expect(Object.keys(payload)).not.toContain("promo");
  });

  it("builds an optional promo tile with a badge and a media key", () => {
    const payload = buildGroupsPayload([
      draftGroup({
        promoEnabled: true,
        promoTitle: "Sale",
        promoHref: "/sale",
        promoDescription: "Up to 50%",
        promoImageUrl: "promo/sale",
        promoBadge: "Hot",
      }),
    ])[0];
    expect(payload.promo).toEqual({
      title: "Sale",
      href: "/sale",
      description: "Up to 50%",
      imageUrl: "promo/sale",
      badge: { text: "Hot" },
    });
    expect(megaMenuGroupSchema.safeParse(payload).success).toBe(true);
  });

  it("rejects protocol-relative, script and backslash hrefs", () => {
    for (const href of ["//evil.example", "javascript:alert(1)", "data:text/html,x", "/\\evil.example"]) {
      expect(isSafeNavHref(href)).toBe(false);
      expect(isSafeInternalHref(href)).toBe(false);
      const errors = validateGroups([draftGroup({ items: [draftItem({ href })] })]);
      expect(errors["groups.0.items.0.href"]).toMatch(/internal path|http\(s\)/);
    }
    expect(isSafeNavHref("https://example.com/promo")).toBe(true);
    expect(isSafeInternalHref("https://example.com/promo")).toBe(false);
  });

  it("validates group bounds, columns and item fields", () => {
    const tooManyGroups = Array.from({ length: MAX_GROUPS + 1 }, () => draftGroup());
    expect(validateGroups(tooManyGroups).groups).toMatch(/At most/);
    const errors = validateGroups([draftGroup({ columns: "5", title: "" })]);
    expect(errors["groups.0.columns"]).toMatch(/Columns/);
    expect(errors["groups.0.title"]).toMatch(/Title/);
    expect(
      validateGroups([draftGroup({ items: Array.from({ length: MAX_ITEMS + 1 }, () => draftItem()) })])[
        "groups.0.items"
      ],
    ).toMatch(/between 1 and/);
  });

  it("offers only safe internal hrefs in the picker", () => {
    const groups = buildGroupsPayload([
      draftGroup({
        items: [draftItem(), draftItem({ href: "javascript:alert(1)" })],
        promoEnabled: true,
        promoTitle: "Sale",
        promoHref: "/sale",
      }),
    ]);
    expect(internalHrefOptions(documentWith(groups))).toEqual([
      "/journal",
      "/sale",
      "/shop",
      "/women/dresses",
    ]);
    expect(internalHrefOptions({})).toEqual([]);
  });

  it("reads and switches groups by link without mutating the document", () => {
    const document = documentWith(buildGroupsPayload([draftGroup()]));
    expect(linkOptions(document)).toEqual([
      { label: "Shop", href: "/shop" },
      { label: "Journal", href: "/journal" },
    ]);
    expect(readGroups(document, 0)[0].title).toBe("Women");
    expect(readGroups(document, 0)[0].items[0].badge).toBe("New");
    expect(readGroups(document, 1)).toEqual([]);
  });

  it("applies groups to one link and preserves every other CMS field", () => {
    const document = documentWith(buildGroupsPayload([draftGroup()]));
    const groups = buildGroupsPayload([draftGroup({ title: "Men", items: [draftItem({ label: "Shirts" })] })]);
    const written = applyGroupsToDocument(document, 0, groups);
    expect(written.versionMark).toBe("keep-me");
    expect(written.shared?.links?.items?.[0].groups).toEqual(groups);
    expect(written.shared?.links?.items?.[1].groups).toBeUndefined();
    expect(written.shared?.regions).toEqual({ links: true });
    expect(document.shared?.links?.items?.[0].groups).not.toEqual(groups);
  });

  it("adds, duplicates, reorders and removes groups immutably", () => {
    const first = draftGroup({ id: "g-first", title: "First" });
    const second = draftGroup({ id: "g-second", title: "Second" });
    const original = [first, second];
    const duplicated = duplicateGroup(original, 0);
    expect(duplicated.map((group) => group.title)).toEqual(["First", "First", "Second"]);
    expect(new Set(duplicated.map((group) => group.id)).size).toBe(3);
    expect(new Set(duplicated[1].items.map((item) => item.id)).size).toBe(1);
    expect(duplicated[1].items[0].id).not.toBe(duplicated[0].items[0].id);
    expect(moveGroup(original, 1, -1).map((group) => group.title)).toEqual(["Second", "First"]);
    expect(moveGroup(original, 0, -1)).toEqual(original);
    expect(removeGroup(original, 0).map((group) => group.title)).toEqual(["Second"]);
    expect(addGroup(original).length).toBe(3);
    expect(newGroup().items.length).toBe(1);
    expect(original.map((group) => group.title)).toEqual(["First", "Second"]);
  });

  it("adds and removes items within a group", () => {
    const original = [draftGroup()];
    expect(addItem(original, 0)[0].items.length).toBe(2);
    const withTwo = addItem(original, 0);
    expect(removeItem(withTwo, 0, 0)[0].items.length).toBe(1);
    expect(updateItem(withTwo, 0, 1, { label: "Tops" })[0].items[1].label).toBe("Tops");
    expect(original[0].items.length).toBe(1);
  });

  it("accepts a valid write document but rejects an unsafe group with a clear message", () => {
    const document = documentWith(buildGroupsPayload([draftGroup()]));
    expect(extractNavigationWrite(document).ok).toBe(true);
    expect(navSettingsSchema.safeParse(document).success).toBe(true);
    const bad = documentWith(buildGroupsPayload([draftGroup({ items: [draftItem({ href: "//evil.example" })] })]));
    const result = extractNavigationWrite(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/href/);
  });

  it("accepts an unconfigured nav response without inventing groups", () => {
    const parsed = navigationResponseSchema.safeParse({ navbar: {}, version: 0, configured: false });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(readGroups(parsed.data.navbar, 0)).toEqual([]);
      expect(linkOptions(parsed.data.navbar)).toEqual([]);
    }
  });
});
