// @vitest-environment jsdom
/**
 * Component-level edge cases for the fix: the empty-footer fallback and the
 * CMS face must be mutually exclusive, and the fallback must stay real routes.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { Footer } from "@ecom/contracts";
import FooterComponent, {
  FALLBACK_FOOTER_LINKS,
  FALLBACK_PAYMENT_KEYS,
  FALLBACK_COPYRIGHT_YEAR,
} from "@/components/shell/Footer";

afterEach(cleanup);

function renderFooter(footer: Footer | null) {
  return render(<FooterComponent footer={footer} />);
}

describe("Footer empty-document fallback", () => {
  it("renders the minimal shell for an unconfigured CMS footer", () => {
    const { container } = renderFooter({});
    expect(container.querySelector('[data-face="minimal"]')).not.toBeNull();
    expect(container.querySelector('[data-face="cms"]')).toBeNull();
  });

  it("does not leak the CMS face when an empty document still has copy fields", () => {
    // The decode risk: a merchant saving only a wordmark must not get a
    // wordmark-only footer with zero links.
    const { container } = renderFooter({ wordmark: "Next.7", tagline: "Made locally", copyright: "©" });
    expect(container.querySelector('[data-face="cms"]')).toBeNull();
    expect(container.textContent).toContain("Next.7");
  });

  it("keeps the minimal shell to real routes only", () => {
    renderFooter(null);
    const nav = screen.getByRole("navigation", { name: "Site links" });
    const links = within(nav).getAllByRole("link");
    expect(links).toHaveLength(FALLBACK_FOOTER_LINKS.length);
    for (const link of links) {
      expect(link.getAttribute("href")).toMatch(/^\/(products|about|privacy|terms)$/);
    }
  });

  it("shows the static payment marks and copyright on the minimal face", () => {
    // Parity with the prototype's bottom bar: an outage footer should still
    // read as designed rather than as a broken page.
    const { container } = renderFooter(null);
    const chips = container.querySelectorAll(".sf-footer__minimal-payments .sf-footer__pay");
    expect(chips).toHaveLength(FALLBACK_PAYMENT_KEYS.length);
    for (const key of FALLBACK_PAYMENT_KEYS) {
      expect(container.querySelector(`.sf-footer__pay[data-icon="${key}"]`)).not.toBeNull();
    }
    expect(container.querySelector(".sf-footer__copyright")?.textContent).toContain(
      `© ${FALLBACK_COPYRIGHT_YEAR}`,
    );
    // No invented navigation: the minimal face never renders CMS columns.
    expect(container.querySelector(".sf-footer__columns")).toBeNull();
    expect(container.querySelector(".sf-footer__social")).toBeNull();
  });

  it("switches to the CMS face once one real navigation element exists", () => {
    const { container } = renderFooter({
      columns: [{ title: "Shop", links: [{ label: "All products", href: "/products" }] }],
    });
    expect(container.querySelector('[data-face="cms"]')).not.toBeNull();
    expect(container.querySelector('[data-face="minimal"]')).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Site links" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Shop" })).not.toBeNull();
  });

  it("switches to the CMS face for contact-only content", () => {
    renderFooter({ contact: { email: "help@example.com" } });
    const mailto = document.querySelector('a[href^="mailto:"]');
    expect(mailto?.getAttribute("href")).toBe("mailto:help@example.com");
    expect(document.querySelector('[data-face="minimal"]')).toBeNull();
  });
});