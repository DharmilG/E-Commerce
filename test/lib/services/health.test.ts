/**
 * Adversarial tests for the health probe: memoisation is a performance choice,
 * but a probe that answers "up" for a dead service, or "down" for a live one, is
 * a correctness bug with shopper-visible consequences.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HEALTH_TTL_MS, resetServiceHealth, serviceHealthy } from "@/lib/services/health";

function fakeFetch(status: number | "throw", timeout = false) {
  return vi.fn(async () => {
    if (status === "throw") {
      const error = new Error(timeout ? "aborted" : "network");
      error.name = timeout ? "TimeoutError" : "TypeError";
      throw error;
    }
    return new Response("{}", { status });
  });
}

describe("serviceHealthy", () => {
  beforeEach(() => {
    resetServiceHealth();
    vi.useRealTimers();
  });

  it("reports up only for a 2xx within the deadline", async () => {
    const up = fakeFetch(200);
    expect(await serviceHealthy("catalog", { fetchFn: up })).toBe("up");

    resetServiceHealth();
    expect(await serviceHealthy("catalog", { fetchFn: fakeFetch(500) })).toBe("down");

    resetServiceHealth();
    expect(await serviceHealthy("catalog", { fetchFn: fakeFetch(404) })).toBe("down");

    resetServiceHealth();
    expect(await serviceHealthy("catalog", { fetchFn: fakeFetch("throw", true) })).toBe("down");

    resetServiceHealth();
    expect(await serviceHealthy("catalog", { fetchFn: fakeFetch("throw") })).toBe("down");
  });

  it("probes once inside the TTL window, then again after it expires", async () => {
    let clock = 1_000_000;
    const now = () => clock;
    const fetchFn = fakeFetch(200);

    await serviceHealthy("catalog", { fetchFn, now });
    await serviceHealthy("catalog", { fetchFn, now });
    await serviceHealthy("catalog", { fetchFn, now });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Inside the window: still one probe, and the result is reused.
    clock += HEALTH_TTL_MS - 1;
    await serviceHealthy("catalog", { fetchFn, now });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    clock += 1;
    await serviceHealthy("catalog", { fetchFn, now });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("lets a recovered service be seen again, and a dead one stay cached", async () => {
    let clock = 1_000_000;
    const now = () => clock;
    const dead = fakeFetch(503);

    expect(await serviceHealthy("cart", { fetchFn: dead, now })).toBe("down");
    expect(await serviceHealthy("cart", { fetchFn: fakeFetch(200), now })).toBe("down");
    expect(dead).toHaveBeenCalledTimes(1);

    clock += HEALTH_TTL_MS + 1;
    expect(await serviceHealthy("cart", { fetchFn: fakeFetch(200), now })).toBe("up");
  });
});