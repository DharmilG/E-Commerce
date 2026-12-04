/**
 * One failure vocabulary for both sides of the BFF. Status 0 means the request
 * never reached the storefront. A 200 with a body that fails zod is
 * `CONTRACT_MISMATCH` (upstream), never a retryable outage.
 */

import type { ZodType } from "zod";

export type FailureKind =
  | "unavailable"
  | "unauthorized"
  | "forbidden"
  | "not-found"
  | "invalid"
  | "conflict"
  | "rate-limited"
  | "upstream";

export interface ServiceFailure {
  ok: false;
  kind: FailureKind;
  status: number;
  code: string | null;
  message: string | null;
}

export type ServiceResult<T> = { ok: true; data: T } | ServiceFailure;

export function kindForStatus(status: number): FailureKind {
  if (status === 0) return "unavailable";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not-found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate-limited";
  if (status === 502) return "upstream";
  if (status >= 500) return "unavailable";
  return "invalid";
}

export function failure(
  status: number,
  code: string | null,
  message: string | null,
): ServiceFailure {
  return { ok: false, kind: kindForStatus(status), status, code, message };
}

export function contractMismatch(status: number, message: string): ServiceFailure {
  return { ok: false, kind: "upstream", status, code: "CONTRACT_MISMATCH", message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readFailure(response: Response): Promise<ServiceFailure> {
  let code: string | null = null;
  let message: string | null = null;
  try {
    const body: unknown = await response.json();
    const envelope = isRecord(body) ? body.error : undefined;
    if (isRecord(envelope)) {
      if (typeof envelope.code === "string") code = envelope.code;
      if (typeof envelope.message === "string") message = envelope.message;
    }
  } catch {
    // A proxy may return HTML. The status text below is still actionable.
  }
  if (message === null || message.length === 0) {
    message = response.statusText || `service returned ${response.status}`;
  }
  return failure(response.status, code, message);
}

export async function readSuccess<T>(
  response: Response,
  schema?: ZodType<T>,
): Promise<ServiceResult<T>> {
  if (response.status === 204) return { ok: true, data: undefined as T };
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    return contractMismatch(response.status, "response body is not JSON");
  }
  if (!schema) return { ok: true, data: raw as T };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path.join(".") || "body";
    const detail = first?.message ? first.message : "failed validation";
    return contractMismatch(response.status, `${where}: ${detail}`);
  }
  return { ok: true, data: parsed.data };
}

export function encodeQuery(
  query: Record<string, string | number | boolean | null | undefined> | undefined,
): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const encoded = params.toString();
  return encoded.length > 0 ? `?${encoded}` : "";
}
