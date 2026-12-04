/**
 * Adversarial tests for hasFooterContent — the goal is to break it, not to
 * restate it. Every case below is a footer document the CMS can legitimately
 * return and that would previously have produced an empty footer.
 */
import { describe, expect, it } from "vitest";
import type { Footer } from "@ecom/contracts";
import { hasFooterContent } from "@/lib/shell/footer";

const empty: Footer = {};

describe("hasFooterContent adversarial cases", () => {
  it("treats an unconfigured footer as content-free", () => {
    expect(hasFooterContent(null)).toBe(false);
    expect(hasFooterContent(undefined)).toBe(false);
    // The exact shape cms-svc returns before anything is saved.
    expect(hasFooterContent(empty)).toBe(false);
  });

  it("does not count decoration that carries no navigation", () => {
    expect(hasFooterContent({ wordmark: "Next.7", tagline: "Made locally" })).toBe(false);
    expect(hasFooterContent({ copyright: "© 2026" })).toBe(false);
    // Payment icons are display-only brand marks: a footer of only payment
    // logos still has nothing to navigate, and must fall back.
    expect(hasFooterContent({ paymentIcons: ["visa", "mastercard"] })).toBe(false);
  });

  it("rejects arrays that exist but are empty", () => {
    expect(hasFooterContent({ columns: [] })).toBe(false);
    expect(hasFooterContent({ social: [] })).toBe(false);
    expect(hasFooterContent({ legal: [] })).toBe(false);
    expect(hasFooterContent({ contact: {} })).toBe(false);
  });

  it("counts the first real navigation element it finds", () => {
    expect(hasFooterContent({ legal: [{ label: "Privacy", href: "/privacy" }] })).toBe(true);
    expect(hasFooterContent({ columns: [{ title: "Shop", links: [{ label: "All", href: "/products" }] }] })).toBe(true);
    expect(hasFooterContent({ social: [{ platform: "instagram", label: "Instagram", url: "https://instagram.com/x" }] })).toBe(true);
  });

  it("treats any contact value as content even when it is the only one", () => {
    expect(hasFooterContent({ contact: { address: "1 Road" } })).toBe(true);
    expect(hasFooterContent({ contact: { phone: "+123" } })).toBe(true);
    expect(hasFooterContent({ contact: { email: "a@b.com" } })).toBe(true);
  });
});