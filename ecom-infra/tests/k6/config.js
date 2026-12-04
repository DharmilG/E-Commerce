// Shared k6 settings for the load suites (tst-003).
//
// k6 runs these files in its own runtime, so `__ENV` is a k6 global and is not
// resolvable under plain node. The suites need a live stack: see ../README.md.

export const BASE_URL = __ENV.BASE_URL ?? 'http://127.0.0.1';
export const SERVICE_KEY = __ENV.INTERNAL_SERVICE_KEY ?? 'local-internal-service-key-1234';

export function requireEnv(name) {
  const value = __ENV[name];
  if (!value) throw new Error(`${name} must be set for this suite (see tests/README.md)`);
  return value;
}

export function jsonHeaders(extra = {}) {
  return {
    'Content-Type': 'application/json',
    'x-service-key': SERVICE_KEY,
    ...extra,
  };
}

/** Every suite asserts p99; p50/p90 are recorded by k6 for trend. */
export function thresholds(p99Ms) {
  return {
    http_req_duration: [`p(99)<${p99Ms}`],
    http_req_failed: ['rate<0.01'],
  };
}
