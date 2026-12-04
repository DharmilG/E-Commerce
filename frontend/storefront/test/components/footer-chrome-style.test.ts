/**
 * Style contract for the footer chrome parity pass: the social chip and the
 * payment chip must match the prototype's geometry and hover treatment, and
 * both must resolve paint through vars rather than literals.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const raw = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");
const css = raw.replace(/\/\*[\s\S]*?\*\//g, "");
const block = (selector: string): string => {
  // Require the selector to end at the opening brace, otherwise `.sf-footer__pay`
  // would match `.sf-footer__payments` and similar prefixes.
  const exact = `${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[\\s,{])`;
  const indexed = css.match(new RegExp(`${exact}[^{}]*\\{([^}]*)\\}`));
  return indexed?.[1] ?? "";
};

describe("footer chrome style contract", () => {
  it("sizes the social chip as a hover surface, not a bare glyph", () => {
    const chip = block(".sf-footer__social a");
    expect(chip).toMatch(/width:\s*var\(--footer-social-chip, 34px\)/);
    expect(chip).toMatch(/height:\s*var\(--footer-social-chip, 34px\)/);
    expect(chip).toMatch(/border-radius:\s*var\(--footer-social-radius, 8px\)/);
    expect(block(".sf-footer__social a:hover")).toMatch(
      /background:\s*var\(--footer-social-hover-bg, rgba\(255, 255, 255, 0\.1\)\)/,
    );
  });

  it("gives the payment chip the prototype's fill, border and hover", () => {
    const chip = block(".sf-footer__pay");
    expect(chip).toMatch(/height:\s*var\(--footer-pay-height, 28px\)/);
    expect(chip).toMatch(/padding:\s*0 var\(--footer-pay-pad, 10px\)/);
    expect(chip).toMatch(/background:\s*var\(--footer-pay-bg, rgba\(255, 255, 255, 0\.08\)\)/);
    const hover = block(".sf-footer__pay:hover");
    expect(hover).toMatch(/background:\s*var\(--footer-pay-hover-bg, rgba\(255, 255, 255, 0\.16\)\)/);
    expect(hover).toMatch(/border-color:\s*var\(--footer-pay-hover-border, rgba\(255, 255, 255, 0\.4\)\)/);
  });

  it("keeps column headings on a muted on-dark tone with no hex in the block", () => {
    const title = block(".sf-footer__col-title");
    expect(title).toMatch(/color:\s*var\(--footer-col-title, rgba\(255, 255, 255, 0\.55\)\)/);
    expect(title).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  });

  it("does not regress the reduced-motion guard for the new transitions", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    const social = css.slice(css.indexOf(".sf-footer__social a"));
    expect(social.split("@media")[0]).toMatch(/transition:/);
  });
});