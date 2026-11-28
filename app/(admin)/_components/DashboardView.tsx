"use client";

import Notice from "@/components/ui/Notice";
import type { DashboardModel } from "@/lib/config/model";

export default function DashboardView({ model }: { model: DashboardModel }) {
  return (
    <div className="flex flex-col gap-6">
      <section className="sf-panel">
        <dl className="grid gap-4 md:grid-cols-2">
          <div>
            <dt className="text-sm text-[var(--muted-foreground)]">Config version</dt>
            <dd className="text-lg font-semibold" data-config-version={model.version}>{model.version}</dd>
          </div>
          <div>
            <dt className="text-sm text-[var(--muted-foreground)]">Storefront status</dt>
            <dd className="text-lg font-semibold" data-config-status={model.status}>{model.status}</dd>
          </div>
        </dl>
      </section>
      <section>
        <h2 className="mb-3 text-lg font-semibold">Administration</h2>
        {model.links.length === 0 ? (
          <Notice state="empty" message="No admin screens are registered." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {model.links.map((link) => (
              <a key={link.key} href={link.href} className="sf-panel block" data-screen={link.key}>
                <strong>{link.label}</strong>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">{link.description}</p>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
