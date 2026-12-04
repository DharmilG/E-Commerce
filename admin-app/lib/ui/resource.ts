/** Pure state mapping shared by every route island. */

import type { ServiceResult } from "@/lib/http/result";

export type ResourcePhase = "loading" | "ready" | "empty" | "error" | "unauthorized" | "forbidden";
export type SavePhase = "idle" | "saving" | "success" | "error";

export interface ResourceState<T> {
  phase: ResourcePhase;
  data: T | null;
  message: string;
}

export interface SaveState {
  phase: SavePhase;
  message: string;
  errors: Record<string, string>;
}

export const IDLE_SAVE: Readonly<SaveState> = { phase: "idle", message: "", errors: {} };

export function describeFailure(failure: { kind: string; code: string | null; message: string | null }): string {
  if (failure.kind === "unauthorized") return "Your session has expired. Sign in again to continue.";
  if (failure.kind === "forbidden") return "Your account does not have the admin role.";
  if (failure.message) return failure.message;
  if (failure.code) return `${failure.kind}: ${failure.code}`;
  return failure.kind;
}

export function phaseForResult<T>(
  result: ServiceResult<T>,
  isEmpty: (data: T) => boolean,
): ResourceState<T> {
  if (result.ok) {
    return isEmpty(result.data)
      ? { phase: "empty", data: result.data, message: "No records returned yet." }
      : { phase: "ready", data: result.data, message: "" };
  }
  if (result.kind === "unauthorized" || result.kind === "forbidden") {
    return { phase: result.kind, data: null, message: describeFailure(result) };
  }
  return { phase: "error", data: null, message: describeFailure(result) };
}
