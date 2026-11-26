"use client";

/** Islands call this origin only. Cookies are HttpOnly; JS never sees a token. */

import type { ZodType } from "zod";
import { readFailure, readSuccess, type ServiceResult } from "@/lib/http/result";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface BffOptions<T> {
  method?: Method;
  body?: unknown;
  schema?: ZodType<T>;
  signal?: AbortSignal;
}

export async function bff<T>(path: string, options: BffOptions<T> = {}): Promise<ServiceResult<T>> {
  const method = options.method ? options.method : "GET";
  const headers: Record<string, string> = { accept: "application/json" };
  const init: RequestInit = {
    method,
    headers,
    credentials: "same-origin",
  };
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  if (options.signal) init.signal = options.signal;

  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      kind: "unavailable",
      status: 0,
      code: aborted ? "ABORTED" : "NETWORK_ERROR",
      message: aborted ? "request cancelled" : "network unreachable",
    };
  }
  if (!response.ok) return readFailure(response);
  return readSuccess(response, options.schema);
}

export function failureMessage(failure: { kind: string; code: string | null; message: string | null }): string {
  if (failure.message) return failure.message;
  if (failure.code) return `${failure.kind} (${failure.code})`;
  return failure.kind;
}
