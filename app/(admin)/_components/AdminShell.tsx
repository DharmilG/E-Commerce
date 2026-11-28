"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import Notice from "@/components/ui/Notice";
import ThemeToggle from "./ThemeToggle";
import { bff, failureMessage } from "@/lib/http/browser";
import type { AdminNavItem } from "@/lib/config/model";

export interface AdminShellProps {
  nav: readonly AdminNavItem[];
  userEmail: string;
  version: string;
  children: ReactNode;
}

/**
 * Group-level island: owns active-link state and sign-out only. Its paint is
 * the static shadcn chrome tokens; no merchant config reaches this element's style.
 */
export default function AdminShell({ nav, userEmail, version, children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [signOutError, setSignOutError] = useState("");

  async function signOut() {
    const result = await bff("/api/auth/logout", { method: "POST" });
    if (!result.ok) {
      setSignOutError(failureMessage(result));
      return;
    }
    router.replace("/signin");
    router.refresh();
  }

  return (
    <div className="sf-shell" data-version={version}>
      <aside className="sf-shell__aside">
        <div className="sf-shell__brand">Storefront Admin</div>
        <nav className="sf-shell__nav" aria-label="Admin sections">
          {nav.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.key}
                href={item.href}
                className="sf-shell__link"
                data-active={active ? "true" : "false"}
                aria-current={active ? "page" : undefined}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-8 flex flex-col gap-2 text-sm">
          <span className="text-[var(--muted-foreground)]" title={userEmail}>{userEmail}</span>
          <ThemeToggle />
          <button className="sf-btn" data-variant="secondary" data-size="sm" onClick={signOut}>
            Sign out
          </button>
          {signOutError.length > 0 ? <Notice state="error" message={signOutError} /> : null}
        </div>
      </aside>
      <main className="sf-shell__main">{children}</main>
    </div>
  );
}
