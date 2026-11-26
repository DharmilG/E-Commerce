import { forbidden, redirect } from "next/navigation";
import type { ReactNode } from "react";
import Notice from "@/components/ui/Notice";
import { hasAdminRole } from "@/lib/auth/roles";
import { currentSession } from "@/lib/auth/session";
import { getStorefrontConfig } from "@/lib/config/client";
import { resolveAdminNav, resolveThemeVars } from "@/lib/config/model";
import { describeFailure } from "@/lib/ui/resource";
import AdminShell from "./_components/AdminShell";

/** Every route under (admin) inherits this role guard. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await currentSession();
  if (!session.ok) {
    if (session.kind === "unauthorized") redirect("/signin?next=%2F");
    return (
      <main className="mx-auto max-w-xl p-8">
        <Notice state="error" message={describeFailure(session)} />
      </main>
    );
  }
  if (!hasAdminRole(session.data.user.roles)) forbidden();

  const config = await getStorefrontConfig();
  if (!config.ok) {
    return (
      <main className="mx-auto max-w-xl p-8">
        <Notice state="error" message={describeFailure(config)} />
      </main>
    );
  }

  return (
    <AdminShell
      nav={resolveAdminNav(config.data.navigation)}
      userEmail={session.data.user.email}
      version={config.data.version}
      themeVars={resolveThemeVars(config.data.theme)}
    >
      {children}
    </AdminShell>
  );
}
