/** Status notice model: six explicit states, never a silent fallback. */

export type NoticeState = "loading" | "empty" | "error" | "unauthorized" | "forbidden" | "success";
export type NoticeTone = "info" | "success" | "error";

export const NOTICE_STATES: readonly NoticeState[] = [
  "loading", "empty", "error", "unauthorized", "forbidden", "success",
];

export const DEFAULT_NOTICE_COPY: Readonly<Record<NoticeState, string>> = {
  loading: "Loading…",
  empty: "Nothing here yet",
  error: "Something went wrong",
  unauthorized: "Please sign in to continue",
  forbidden: "You do not have access to this page",
  success: "Saved",
};

export interface NoticeField {
  title?: string;
  message?: string;
}

export interface ResolvedNotice {
  state: NoticeState;
  title: string;
  message: string;
  tone: NoticeTone;
}

export function resolveNotice(
  state: NoticeState,
  flat: NoticeField = {},
  options: NoticeField = {},
): ResolvedNotice {
  const safeState = NOTICE_STATES.includes(state) ? state : "error";
  const title = flat.title !== undefined ? flat.title : options.title !== undefined ? options.title : DEFAULT_NOTICE_COPY[safeState];
  const message = flat.message !== undefined ? flat.message : options.message !== undefined ? options.message : "";
  const tone: NoticeTone =
    safeState === "success" ? "success" :
    safeState === "error" || safeState === "unauthorized" || safeState === "forbidden" ? "error" :
    "info";
  return { state: safeState, title, message, tone };
}
