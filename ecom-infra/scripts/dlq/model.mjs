/**
 * Pure model for the order.created.dlq replay tool (inf-006).
 * No docker, no Kafka, no filesystem — covered by replay.test.mjs.
 */

export const TOPIC = 'order.created.dlq';
export const CONSUMERS = ['cart-svc', 'catalog-svc', 'notify-svc', 'analytics-svc'];
export const DEFAULT_MAX_MESSAGES = 50;
export const DEFAULT_MAX_BATCHES = 20;
export const LADDER_BUDGET_MS = 20_000;
export const MIN_MESSAGING_VERSION = '0.5.0';

/** `Partition:1 Offset:9 key\t{json}` from kafka-console-consumer with print props. */
export function parseDlqLine(line) {
  const match = /^Partition:(\d+)\s+Offset:(\d+)\s+([^\t]*)\t(.*)$/.exec(line.trim());
  if (!match) throw new Error(`unparseable DLQ line: ${line.slice(0, 120)}`);
  const record = JSON.parse(match[4]);
  const payload = record.originalPayload ?? record;
  return {
    partition: Number(match[1]),
    offset: Number(match[2]),
    key: match[3],
    record,
    eventId: typeof payload.id === 'string' ? payload.id : null,
    legacy: Boolean(payload.topic || payload.eventType),
    canonical: Boolean(payload.type && payload.version && payload.id && payload.idempotencyKey
      && !payload.topic && !payload.eventType),
  };
}

/**
 * Counters are reconciliation inputs, not claims: `read` must equal the sum of
 * its classifications, and a dry run must never report a replay or commit.
 */
export function classify(records) {
  const ids = new Set();
  const counters = { read: 0, canonical: 0, legacy: 0, other: 0, duplicateIds: 0, replayable: 0 };
  for (const record of records) {
    counters.read += 1;
    if (record.legacy) counters.legacy += 1;
    else if (record.canonical) counters.canonical += 1;
    else counters.other += 1;
    // Only replay candidates count as duplicates: legacy envelopes are skipped,
    // so counting their repeats would break the canonical reconciliation.
    const duplicate = Boolean(record.canonical && record.eventId && ids.has(record.eventId));
    if (duplicate) counters.duplicateIds += 1;
    if (record.canonical && record.eventId && !duplicate) counters.replayable += 1;
    if (record.eventId) ids.add(record.eventId);
  }
  return counters;
}

/**
 * Partition windows of offsets that are safe to commit: the contiguous prefix
 * from the first read offset where every record was settled (replayed,
 * duplicate, or explicitly discarded). A parked record stops its partition.
 */
export function commitWindows(records, settledKeys) {
  const states = new Map();
  for (const record of [...records].sort((a, b) => a.partition - b.partition || a.offset - b.offset)) {
    let state = states.get(record.partition);
    if (!state) {
      state = { cursor: record.offset, last: -1, count: 0, blocked: false };
      states.set(record.partition, state);
    }
    if (state.blocked) continue;
    const key = `${record.partition}:${record.offset}`;
    if (!settledKeys.has(key)) { state.blocked = true; continue; }
    if (record.offset !== state.cursor) { state.blocked = true; continue; }
    state.last = record.offset;
    state.cursor += 1;
    state.count += 1;
  }
  return new Map([...states]
    .filter(([, state]) => state.count > 0)
    .map(([partition, state]) => [partition, { lastOffset: state.last, count: state.count }]));
}

export function reconcile(counters, { dryRun, discardLegacy = false }) {
  const errors = [];
  if (counters.read !== counters.canonical + counters.legacy + (counters.other ?? 0)) {
    errors.push(`read ${counters.read} != canonical ${counters.canonical} + legacy ${counters.legacy} + other ${counters.other ?? 0}`);
  }
  if (counters.replayable + counters.duplicateIds !== counters.canonical) {
    errors.push(`canonical ${counters.canonical} != replayable ${counters.replayable} + duplicate ids ${counters.duplicateIds}`);
  }
  if (dryRun && (counters.replayed || counters.committed || counters.duplicate)) {
    errors.push('dry run reported a mutating counter');
  }
  if (!dryRun && counters.read !==
      (counters.replayed ?? 0) + (counters.duplicate ?? 0) + (counters.skipped ?? 0) + (counters.parked ?? 0)) {
    errors.push(`drain ${counters.read} != replayed + duplicate + skipped + parked`);
  }
  const replayableCount = (counters.replayed ?? 0) + (counters.duplicate ?? 0)
    + (discardLegacy ? (counters.skipped ?? 0) : 0);
  if (!dryRun && (counters.committed ?? 0) > replayableCount) {
    errors.push(`committed exceeds settled records (${replayableCount})`);
  }
  return { ok: errors.length === 0, errors };
}

/** Compare only numeric dot-separated versions; the pin is exact elsewhere. */
export function versionAtLeast(actual, minimum) {
  const parse = (value) => String(value).split('.').map((part) => Number(part) || 0);
  const a = parse(actual); const b = parse(minimum);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] ?? 0) > (b[i] ?? 0)) return true;
    if ((a[i] ?? 0) < (b[i] ?? 0)) return false;
  }
  return true;
}

/** One row per order.created consumer; every row must prove bounded retries. */
export function evaluateGuard(rows) {
  const reasons = [];
  for (const name of CONSUMERS) {
    const row = rows.find((item) => item.name === name);
    if (!row) { reasons.push(`${name}: no evidence`); continue; }
    if (!versionAtLeast(row.version, MIN_MESSAGING_VERSION)) {
      reasons.push(`${name}: @ecom/messaging ${row.version} < ${MIN_MESSAGING_VERSION} (unbounded ladder)`);
    }
    if (!row.budgetBytes) {
      reasons.push(`${name}: retryBudgetMs is not wired to the bounded ladder constant`);
    } else if (row.budgetMs === null || row.budgetMs > LADDER_BUDGET_MS) {
      reasons.push(`${name}: retryBudgetMs ${row.budgetMs ?? 'absent'} (want <= ${LADDER_BUDGET_MS})`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}
