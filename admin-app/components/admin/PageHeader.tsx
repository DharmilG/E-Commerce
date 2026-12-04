import type { ReactNode } from "react";

export interface PageHeaderProps {
  title: string;
  description: string;
  actions?: ReactNode;
}

/** Composed dumb block: props â†’ JSX. No fetch, no state. */
export default function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="sf-shell__header mb-6">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-sm text-[var(--muted-foreground)]">{description}</p>
      </div>
      {actions}
    </header>
  );
}
