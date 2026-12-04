"use client";

import Notice from "@/components/ui/Notice";
import type { ResourcePhase } from "@/lib/ui/resource";

interface StateNoticeProps {
  phase: ResourcePhase;
  message: string;
}

/** One explicit read-state face for every admin screen. */
export default function StateNotice({ phase, message }: StateNoticeProps) {
  if (phase === "ready") return null;
  return (
    <Notice
      state={phase}
      message={message}
      action={
        phase === "unauthorized" ? (
          <a className="sf-rows__link" href="/signin">Go to sign in</a>
        ) : phase === "error" ? (
          <button className="sf-btn" data-variant="secondary" onClick={() => window.location.reload()}>
            Try again
          </button>
        ) : undefined
      }
    />
  );
}
