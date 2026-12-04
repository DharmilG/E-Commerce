import type { ReactNode } from "react";
import { resolveNotice, type NoticeField, type NoticeState } from "@/lib/ui/notice";

export interface NoticeProps extends NoticeField {
  state: NoticeState;
  children?: ReactNode;
  action?: ReactNode;
  /** Lowest precedence, for shared status panels. */
  options?: NoticeField;
}

/** Dumb status face. Data-state and data-tone are the only style hooks. */
export default function Notice({ state, title, message, children, action, options }: NoticeProps) {
  const resolved = resolveNotice(state, { title, message }, options);
  const role = resolved.tone === "error" ? "alert" : "status";
  return (
    <div className="sf-notice flex flex-col gap-2" data-state={resolved.state} data-tone={resolved.tone} role={role}>
      <strong className="sf-notice__title">{resolved.title}</strong>
      {resolved.message.length > 0 ? <p className="sf-notice__message">{resolved.message}</p> : null}
      {children}
      {action}
    </div>
  );
}
