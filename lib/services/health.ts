/**
 * Service health probe — sf-108.
 *
 * One probe per service, at the root of where that service is used (its client
 * factory), never in a page. A dead service costs a 500 ms timeout, not a stalled
 * render, because the probe is memoised twice: React `cache()` for one probe per
 * render, and a short module TTL so a page that reads one service five times
 * probes once.
 *
 * Never cached in the Next Data Cache on purpose: a cached "healthy" answer
 * would keep serving live fallbacks after the service recovered.
 */

import { cache } from "react";
import { serviceUrl, type ServiceName } from "@/lib/services/urls";

export const HEALTH_PATH = "/health/ready";
export const HEALTH_TIMEOUT_MS = 500;
/** Bounded so a flapping service cannot stall a render loop behind probes. */
export const HEALTH_TTL_MS = 5000;

export type HealthState = "up" | "down";

interface Probe {
  state: HealthState;
  at: number;
}

const probes = new Map<ServiceName, Probe>();

/**
 * Timeouts are the only writes here, so no React state is involved. A test can
 * pass `now` to avoid depending on the clock.
 */
async function probeService(
  name: ServiceName,
  fetchFn: typeof fetch,
): Promise<HealthState> {
  const base = serviceUrl(name).replace(/\/+$/, "");
  try {
    const response = await fetchFn(`${base}${HEALTH_PATH}`, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      cache: "no-store",
    });
    return response.ok ? "up" : "down";
  } catch {
    return "down";
  }
}

export interface ServiceHealthOptions {
  fetchFn?: typeof fetch;
  ttlMs?: number;
  now?: () => number;
}

/**
 * `up` for a 2xx within 500 ms, `down` for anything else. Memoised per request by
 * React and per process by the TTL window.
 */
export function serviceHealthy(
  name: ServiceName,
  options: ServiceHealthOptions = {},
): Promise<HealthState> {
  const fetchFn = options.fetchFn ?? fetch;
  const ttlMs = options.ttlMs ?? HEALTH_TTL_MS;
  const now = options.now ?? (() => Date.now());
  const cached = probes.get(name);
  if (cached !== undefined && now() - cached.at < ttlMs) {
    return cache(async () => cached.state)();
  }
  return cache(async () => {
    const state = await probeService(name, fetchFn);
    probes.set(name, { state, at: now() });
    return state;
  })();
}

/** Test seam: forget every memoised probe. */
export function resetServiceHealth(): void {
  probes.clear();
}