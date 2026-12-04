/**
 * Server-only thin client. The ONLY place that talks to the storefront origin.
 * It never sees a service URL, and it forwards only the two auth cookies.
 * Injectable fetch/schema keep every path testable without a network.
 */

import type { ZodType } from "zod";
import { encodeQuery, failure, readFailure, readSuccess, type ServiceResult } from "@/lib/http/result";
import { authSetCookies } from "./cookies";
import { storefrontOrigin } from "./origin";
import type { Method } from "./allowlist";

export interface StorefrontCall<T> {
  path: string;
  method?: Method;
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  cookieHeader?: string;
  schema?: ZodType<T>;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  /** Promote copied auth cookies to SameSite=None; Secure behind the TLS edge. */
  crossOrigin?: boolean;
}

export interface StorefrontResponse<T> {
  result: ServiceResult<T>;
  /** Auth Set-Cookie headers from the storefront, sanitised for the admin host. */
  setCookies: string[];
}

export const STOREFRONT_TIMEOUT_MS = 8000;

export async function callStorefront<T>(options: StorefrontCall<T>): Promise<StorefrontResponse<T>> {
  const method = options.method ? options.method : "GET";
  const url = `${storefrontOrigin()}${options.path}${encodeQuery(options.query)}`;
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.cookieHeader) headers.cookie = options.cookieHeader;
  const init: RequestInit = {
    method,
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(options.timeoutMs ? options.timeoutMs : STOREFRONT_TIMEOUT_MS),
  };
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }

  const fetchFn = options.fetchFn ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(url, init);
  } catch {
    return { result: failure(0, "NETWORK_ERROR", "storefront unreachable"), setCookies: [] };
  }

  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const setCookies = authSetCookies(cookies, { crossOrigin: options.crossOrigin === true });
  const result = response.ok
    ? await readSuccess(response, options.schema)
    : await readFailure(response);
  return { result, setCookies };
}
