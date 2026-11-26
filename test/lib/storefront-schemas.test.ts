import { describe, expect, it } from "vitest";
import {
  normalizeBadges,
  normalizeEntities,
  normalizeOrder,
  normalizeOrders,
  sessionSchema,
  storefrontConfigSchema,
} from "@/lib/storefront/schemas";

const config = {
  version: "1.4.0",
  theme: { primaryColor: "#123456" },
  navigation: [{ key: "theme", label: "Appearance" }],
  footer: {},
  badges: [],
};

describe("storefront schemas", () => {
  it("accepts the config contract and rejects a broken one", () => {
    expect(storefrontConfigSchema.safeParse(config).success).toBe(true);
    expect(storefrontConfigSchema.safeParse({ ...config, version: 2 }).success).toBe(false);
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
