import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Dumb internal link. Next's client router preserves the persistent root layout
 * across route-group changes; a plain <a> would force a document reload and
 * remount the navbar and footer. External links stay ordinary anchors.
 */
export interface ChromeLinkProps {
  href: string;
  children: ReactNode;
  className?: string;
  "aria-current"?: "page";
  "data-highlight"?: string;
  "data-current"?: string;
}

export default function ChromeLink({ href, children, ...rest }: ChromeLinkProps) {
  const internal = href.startsWith("/") && !href.startsWith("//");
  if (!internal) {
    return <a href={href} {...rest}>{children}</a>;
  }
  return <Link href={href} {...rest}>{children}</Link>;
}
