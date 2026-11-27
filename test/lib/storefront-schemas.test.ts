import { describe, expect, it } from "vitest";
import {
  extractThemeWrite,
  normalizeBadges,
  normalizeEntities,
  normalizeNavigation,
  normalizeOrder,
  normalizeOrders,
  sessionSchema,
  storefrontConfigSchema,
} from "@/lib/storefront/schemas";

const config = {
  configVersion: "2.2.0",
  revision: 7,
  theme: { "--color-brand": "#123456", "--radius-card": 12 },
  palette: { brand: { brand: "#123456", brandHover: "" } },
  navigation: [{ key: "theme", label: "Appearance" }],
  footer: {},
  badges: [],
};

describe("storefront schemas", () => {
  it("accepts a string configVersion and numeric revision", () => {
    const parsed = storefrontConfigSchema.safeParse(config);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.configVersion).toBe("2.2.0");
      expect(parsed.data.revision).toBe(7);
    }
  });

  it("accepts the deprecated numeric version alias but rejects numeric configVersion", () => {
    const withAlias = storefrontConfigSchema.safeParse({ ...config, revision: undefined, version: 4 });
    expect(withAlias.success).toBe(true);
    if (withAlias.success) expect(withAlias.data.revision).toBe(4);
    expect(storefrontConfigSchema.safeParse({ ...config, configVersion: 2 }).success).toBe(false);
    expect(storefrontConfigSchema.safeParse({ ...config, configVersion: "2.2.0", version: "7" }).success).toBe(false);
    expect(storefrontConfigSchema.safeParse({ ...config, revision: undefined, version: undefined }).success).toBe(false);
  });

  it("normalises the object navigation envelope into items", () => {
    const items = [{ kind: "custom", label: "Journal", href: "/journal" }];
    expect(normalizeNavigation({ shared: { links: { items } } })).toEqual(items);
    expect(normalizeNavigation(items)).toEqual(items);
    expect(normalizeNavigation({})).toEqual([]);
  });

  it("validates the versioned theme write envelope before forwarding only its theme", () => {
    const payload = { configVersion: "2.2.0", theme: { palette: { brand: { brand: "" } } } };
    const write = extractThemeWrite(payload);
    expect(write.ok).toBe(true);
    if (write.ok) expect(write.theme).toEqual(payload.theme);
    expect(extractThemeWrite({ ...payload, configVersion: 7 }).ok).toBe(false);
    expect(extractThemeWrite({ ...payload, primaryColor: "#123456" }).ok).toBe(false);
  });

  it("requires a user with roles for the session", () => {
    expect(sessionSchema.safeParse({ user: { id: "1", email: "a@b.co", roles: ["admin"] } }).success).toBe(true);
    expect(sessionSchema.safeParse({ user: { id: "1", email: "a@b.co" } }).success).toBe(false);
  });

  it("normalises collection envelopes explicitly", () => {
    expect(normalizeEntities([{ id: "s1" }])[0].id).toBe("s1");
    expect(normalizeEntities({ sections: [{ id: "s2" }] })[0].id).toBe("s2");
    expect(normalizeOrders({ orders: [{ id: "o1" }] })[0].id).toBe("o1");
    expect(normalizeBadges({ badges: [{ name: "VIP" }] })[0].name).toBe("VIP");
    expect(normalizeOrder({ order: { id: "o2" } }).id).toBe("o2");
  });
});
