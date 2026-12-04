#!/usr/bin/env node
/**
 * inf-009 — outbox relay, lag and queue metrics with alerts.
 *
 *   node scripts/observability/relay.mjs > relay.prom
 *
 * Adds three relay series to the inf-005 transport series:
 *   ecom_outbox_failed_rows{store}
 *   ecom_outbox_relay_lease_seconds{store}
 *   ecom_outbox_relay_lock_held{store}
 *
 * Runtime-dependent collection is UNVERIFIED here. The state model and alert
 * evaluation are pure and are covered by relay.test.mjs without a stack.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toPrometheusLine } from './collect.mjs';

const docker = (args, options = {}) =>
  execFileSync('docker', args, { encoding: 'utf8', ...options }).trim();
const psql = (sql) => docker(['exec', 'ecom-pg', 'psql', '-U', process.env.POSTGRES_USER ?? 'ecom', '-d', 'ecom', '-tAc', sql]);
const mongosh = (script) => docker(['exec', 'ecom-mongo', 'mongosh', '--quiet', '--eval', script]);

export const RELAY_SERIES = Object.freeze({
  ecom_outbox_failed_rows: { type: 'gauge', help: 'Rows parked at failed status per producer store.' },
  ecom_outbox_relay_lease_seconds: { type: 'gauge', help: 'Remaining seconds on the active relay lease; 0 when no lease is held.' },
  ecom_outbox_relay_lock_held: { type: 'gauge', help: '1 when the relay currently holds a lease.' },
});

export const POSTGRES_OUTBOX_STORES = Object.freeze(['auth', 'cart', 'catalog', 'order', 'import']);
export const ALL_OUTBOX_STORES = Object.freeze([...POSTGRES_OUTBOX_STORES, 'cms']);

/** Fresh per-store state. No `??` fallbacks: a missing store is a bug, not a zero. */
export function emptyRelayState(stores = ALL_OUTBOX_STORES) {
  return Object.fromEntries(stores.map((store) => [store, {
    failedRows: 0,
    leaseSeconds: 0,
    lockHeld: false,
    forcedFailures: 0,
  }]));
}

/**
 * Model a forced failed publish. The relay parks the row at `failed` after the
 * retry ladder, so one forced failure increments the failed-row gauge as well
 * as the forced-failure counter. This is the exact transition the alert test
 * exercises without needing a live broker.
 */
export function forceFailedPublish(state, store) {
  if (!state[store]) throw new Error(`unknown store ${store}`);
  return {
    ...state,
    [store]: {
      ...state[store],
      failedRows: state[store].failedRows + 1,
      forcedFailures: state[store].forcedFailures + 1,
    },
  };
}

/** Replace observed values for one store. */
export function observeRelay(state, store, values) {
  if (!state[store]) throw new Error(`unknown store ${store}`);
  return { ...state, [store]: { ...state[store], ...values } };
}

/**
 * A rule fires only when its threshold is exceeded and the condition has
 * held for the configured window. `sustainedSeconds` is supplied by the
 * caller so the boundary is testable without sleeping.
 */
export function evaluateAlerts(state, rules, sustainedSeconds) {
  const active = {};
  for (const rule of rules) {
    const hits = [];
    for (const [store, values] of Object.entries(state)) {
      const value = values[rule.field];
      if (value === undefined) continue;
      if (value > rule.greaterThan && sustainedSeconds >= rule.forSeconds) hits.push(store);
    }
    if (hits.length) active[rule.id] = hits;
  }
  return active;
}

export function relaySamples(state) {
  const samples = [];
  for (const [store, values] of Object.entries(state)) {
    samples.push({ name: 'ecom_outbox_failed_rows', labels: { store }, value: values.failedRows });
    samples.push({ name: 'ecom_outbox_relay_lease_seconds', labels: { store }, value: values.leaseSeconds });
    samples.push({ name: 'ecom_outbox_relay_lock_held', labels: { store }, value: values.lockHeld ? 1 : 0 });
  }
  return samples;
}

export function renderRelay(samples) {
  const lines = [];
  for (const [name, meta] of Object.entries(RELAY_SERIES)) {
    lines.push(`# HELP ${name} ${meta.help}`, `# TYPE ${name} ${meta.type}`);
  }
  for (const sample of samples) {
    if (!RELAY_SERIES[sample.name]) throw new Error(`unknown relay series ${sample.name}`);
    lines.push(toPrometheusLine(sample.name, sample.labels, sample.value));
  }
  return `${lines.join('\n')}\n`;
}

function observePostgres() {
  return POSTGRES_OUTBOX_STORES.map((store) => {
    const failed = Number(psql(`select count(*) from "${store}".outbox where status = 'failed'`));
    // Postgres advisory locks cannot be inspected without acquiring one, so
    // the active per-row lease is the non-destructive observable proxy. A
    // crashed relay leaves a locked_until that stays in the future until it
    // expires; lock_held sustained past one batch is the stall signal.
    const remaining = Number(psql(
      `select coalesce(extract(epoch from (max(locked_until) - now()))::bigint, 0) ` +
      `from "${store}".outbox where status = 'pending' and locked_until > now()`,
    ));
    return { failedRows: failed, leaseSeconds: Math.max(0, remaining), lockHeld: remaining > 0 };
  });
}

function observeMongo() {
  const script = `
    const doc = db.getSiblingDB('ecom_cms').cms_outbox_locks.findOne({ _id: 'relay' });
    const failed = db.getSiblingDB('ecom_cms').cms_outbox.countDocuments({ status: 'failed' });
    const now = Date.now();
    const held = doc && doc.locked_until && new Date(doc.locked_until).getTime() > now;
    const age = held ? Math.floor((new Date(doc.locked_until).getTime() - now) / 1000) : 0;
    print(JSON.stringify({ failed, held: Boolean(held), age }));
  `;
  const out = JSON.parse(mongosh(script));
  return { failedRows: out.failed, leaseSeconds: out.age, lockHeld: out.held };
}

export function collectRelay() {
  let state = emptyRelayState();
  const observed = [...observePostgres(), observeMongo()];
  ALL_OUTBOX_STORES.forEach((store, index) => {
    state = observeRelay(state, store, observed[index]);
  });
  return state;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(renderRelay(relaySamples(collectRelay())));
}
