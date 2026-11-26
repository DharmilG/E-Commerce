#!/usr/bin/env node
/**
 * tst-002 — failure injection and P0 regression gate against the live stack.
 *
 *   pnpm e2e:faults
 *
 * Each fault is isolated and restored in `finally`: a failed injection never
 * leaves Kafka, Redis or a database trigger disabled. The run reports exactly
 * which injections executed and which were skipped because the stack could not
 * support them.
 */
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { kafka, kafkaCapture } from '../kafka.mjs';
import {
  SERVICES,
  applySqlFile,
  buildIfNeeded,
  compose,
  dependencyRows,
  docker,
  ensureDependencies,
  healthy,
  launch,
  mongosh,
  psql,
  record,
  stopAll,
  waitFor,
} from './support.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1';
const TIMEOUT = Number(process.env.E2E_TIMEOUT_MS ?? 45_000);
const RUN = randomUUID().slice(0, 8);
const PORT = { auth: 4010, catalog: 4020, cart: 4030, order: 4040, notify: 4080 };
const GROUPS = ['cart-svc', 'catalog-svc', 'notify-svc', 'analytics-svc'];

const NAMES = [
  'preflight: stack healthy',
  'injection: Kafka down leaves outbox lossless',
  'injection: Kafka down publishes after recovery',
  'injection: duplicate delivery has one side effect',
  'injection: malformed payload reaches DLQ and group advances',
  'injection: Redis-down checkout fails closed',
  'injection: DB failure after capture leaves no orphan payment',
  'invariant: no captured payment without an order',
];

async function api(method, service, path, { token, body, headers: extra = {}, expect = 200, timeoutMs = 10_000 } = {}) {
  const headers = { ...extra };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}:${PORT[service]}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* body not JSON */ }
  return { status: response.status, body: parsed, text };
}

const one = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean)[0] ?? '';
const pgInput = (sql) => docker(['exec', '-i', 'ecom-pg', 'psql', '-U', process.env.POSTGRES_USER ?? 'ecom',
  '-d', 'ecom', '-f', '-'], { input: sql });

function offsets(topic) {
  return Object.fromEntries(kafka('kafka-get-offsets.sh', ['--topic', topic])
    .split('\n').filter(Boolean).map((line) => {
      const match = /^(.+):(\d+):(\d+)$/.exec(line.trim());
      return [Number(match[2]), Number(match[3])];
    }));
}

const depth = (map) => Object.values(map).reduce((a, b) => a + b, 0);

function groupOffsets() {
  const rows = kafka('kafka-consumer-groups.sh', ['--describe', '--all-groups'])
    .split('\n').filter((line) => line.trim().startsWith('GROUP') === false);
  const out = {};
  for (const line of rows) {
    const cols = line.trim().split(/\s+/);
    if (!GROUPS.includes(cols[0]) || cols[1] !== 'order.created') continue;
    out[cols[0]] = (out[cols[0]] ?? 0) + (cols[3] === '-' ? 0 : Number(cols[3]));
  }
  return out;
}

async function healthyContainer(service) {
  return waitFor(`${service} healthy`, () => {
    const row = dependencyRows().find((item) => item.Service === service);
    return row?.State === 'running' && (row.Health ?? 'healthy') === 'healthy';
  }, { timeoutMs: TIMEOUT, intervalMs: 1000 });
}

async function startServices(results, running) {
  for (const spec of SERVICES) {
    try {
      const child = launch(spec, buildIfNeeded(spec));
      running.push(child);
      await waitFor(`${spec.name} health`, () => healthy(`${BASE}:${spec.port}/health`),
        { timeoutMs: TIMEOUT, intervalMs: 400 });
    } catch (error) {
      record(results, 'FAIL', `preflight: service ${spec.name}`, error.message);
      throw error;
    }
  }
}

async function closeContainer(service, fn) {
  compose(['stop', service]);
  try { return await fn(); } finally {
    try { compose(['start', service]); await healthyContainer(service); } catch (error) {
      console.error(`restore ${service} FAILED: ${error.message}`);
    }
  }
}

async function main() {
  const results = [];
  const running = [];
  let dbTriggerCreated = false;

  try {
    const deps = ensureDependencies({ allowUp: false });
    if (!deps.ok) {
      record(results, 'SKIP', 'preflight: stack healthy', `${deps.reason} (${deps.detail})`);
      return { results, running };
    }
    record(results, 'PASS', 'preflight: stack healthy', 'six containers running and healthy');

    await startServices(results, running);
    applySqlFile('ecom', fileURLToPath(new URL(
      '../../../notify-svc/db/001-notify-schema.sql', import.meta.url)));
    for (const group of GROUPS) {
      kafka('kafka-consumer-groups.sh', [
        '--reset-offsets', '--to-latest', '--all-topics', '--execute', '--group', group,
      ], { allowFailure: true });
    }

    const email = `fault-${RUN}@ecom.test`;
    await api('POST', 'auth', '/api/v1/auth/register', {
      body: { email, password: 'FaultPass2026!', firstName: 'Fault', lastName: 'Runner' }, expect: 201,
    });
    pgInput(`INSERT INTO auth.user_roles (user_id, role_id)
      SELECT u.id, r.id FROM auth.users u, auth.roles r
      WHERE u.email = '${email}' AND r.slug = 'admin' ON CONFLICT DO NOTHING;`);
    const login = await api('POST', 'auth', '/api/v1/auth/login', {
      body: { email, password: 'FaultPass2026!' },
    });
    const token = login.body.accessToken;
    const userId = one(psql('ecom', `select id from auth.users where email = '${email}'`));
    const productId = randomUUID();
    pgInput(`INSERT INTO catalog.products (id, sku, name, slug, price, stock, status)
      VALUES ('${productId}', 'FAULT-${RUN}', 'Fault product ${RUN}', 'fault-${RUN}', 25.00, 20, 'active');`);

    const checkout = (key, markers = {}) => api('POST', 'order', '/api/v1/checkout', {
      token, expect: undefined,
      headers: { 'x-idempotency-key': key },
      body: {
        items: [{ productId, qty: 1 }],
        shippingAddress: {
          line1: markers.line1 ?? '1 Fault Street', city: 'San Francisco',
          state: 'CA', postalCode: '94103', country: 'US',
        },
        billingAddress: {
          line1: markers.line1 ?? '1 Fault Street', city: 'San Francisco',
          state: 'CA', postalCode: '94103', country: 'US',
        },
        payment: { provider: 'mock' },
      },
      timeoutMs: 25_000,
    });

    // --- 1. Kafka down: the outbox must retain and eventually publish ---------
    const stalled = [];
    const dlqBefore = offsets('order.created.dlq');
    compose(['stop', 'kafka']);
    try {
      const down = await checkout(`kafka-down-${RUN}`);
      if (down.status !== 201) throw new Error(`checkout during Kafka outage returned ${down.status}: ${down.text.slice(0, 200)}`);
      const orderId = down.body.orderId;
      const held = await waitFor('held outbox row', () => one(psql('ecom',
        `select status from "order".outbox where aggregate_id = '${orderId}' and event_type = 'order.created' order by created_at desc limit 1`)),
      { timeoutMs: 10_000, until: (status) => status === 'pending' || status === 'failed' });
      record(results, 'PASS', 'injection: Kafka down leaves outbox lossless',
        `order ${orderId} had outbox status ${held} while broker was down`);
      compose(['start', 'kafka']);
      await healthyContainer('kafka');
      const eventId = await waitFor('published after broker returns', () => one(psql('ecom',
        `select event_id::text from "order".outbox where aggregate_id = '${orderId}' and event_type = 'order.created' and status = 'published' order by published_at desc limit 1`)),
      { timeoutMs: TIMEOUT });
      for (const group of GROUPS) {
        try {
          await waitFor(`${group} claim after recovery`, () => {
            if (group === 'analytics-svc') {
              return mongosh(`print(JSON.stringify(db.getSiblingDB('ecom_analytics').processed_events.countDocuments({eventId: '${eventId}'})))`);
            }
            return one(psql('ecom',
              group === 'notify-svc'
                ? `select count(*) from notify.processed_events where event_id = '${eventId}'`
                : `select count(*) from ${group.split('-')[0]}.processed_events where event_id = '${eventId}'`));
          }, { timeoutMs: TIMEOUT, until: (count) => Number(count) >= 1 });
        } catch {
          stalled.push(group);
        }
      }
      record(results, stalled.length ? 'FAIL' : 'PASS', 'injection: Kafka down publishes after recovery',
        stalled.length
          ? `event ${eventId} published, but ${stalled.join(', ')} never reclaimed it after broker restart`
          : `event ${eventId} published and claimed by all four groups after recovery`);

      const activeGroups = GROUPS.filter((group) => !stalled.includes(group));

      // --- 2. Duplicate delivery ---------------------------------------------
      const envelope = JSON.parse(one(psql('ecom',
        `select envelope::text from "order".outbox where event_id = '${eventId}'`)));
      const beforeGroups = groupOffsets();
      const counts = () => ({
        orders: one(psql('ecom', `select count(*) from "order".orders where user_id = '${userId}'`)),
        cart: one(psql('ecom', `select count(*) from cart.carts where user_id = '${userId}' and status = 'converted'`)),
        notify: one(psql('ecom', `select count(*) from notify.email_logs where idempotency_key = 'event:${eventId}'`)),
      });
      const before = counts();
      const produced = kafkaCapture('kafka-console-producer.sh', [
        '--topic', 'order.created', '--property', 'parse.key=true', '--property', 'key.separator=|',
      ], { input: `${orderId}|${JSON.stringify(envelope)}\n` });
      if (produced.code !== 0 || /UNKNOWN_TOPIC|ERROR|Exception/.test(produced.output)) {
        throw new Error(`duplicate produce failed: ${produced.output.slice(0, 200)}`);
      }
      await waitFor('duplicate consumed', () => activeGroups.every((g) => groupOffsets()[g] > beforeGroups[g]),
        { timeoutMs: TIMEOUT, intervalMs: 500 });
      const after = counts();
      const changed = Object.keys(before).filter((key) => before[key] !== after[key]);
      record(results, changed.length ? 'FAIL' : 'PASS', 'injection: duplicate delivery has one side effect',
        changed.length ? `${changed.join(',')} changed` : JSON.stringify(after));

      // --- 3. Malformed payload to the DLQ -----------------------------------
      const marker = `malformed-${RUN}`;
      const dlqPre = offsets('order.created.dlq');
      const groupsPre = groupOffsets();
      const bad = kafkaCapture('kafka-console-producer.sh', [
        '--topic', 'order.created', '--property', 'parse.key=true', '--property', 'key.separator=|',
      ], { input: `${marker}|{"id":"${marker}","type":"order.created","version":1,"payload":{"userId":` });
      if (bad.code !== 0 || /UNKNOWN_TOPIC|ERROR|Exception/.test(bad.output)) {
        throw new Error(`malformed produce failed: ${bad.output.slice(0, 200)}`);
      }
      await waitFor('malformed record dead-lettered', () => depth(offsets('order.created.dlq')) > depth(dlqPre),
        { timeoutMs: TIMEOUT });
      await waitFor('groups advanced past malformed record', () =>
        activeGroups.every((g) => groupOffsets()[g] > groupsPre[g]),
      { timeoutMs: TIMEOUT, intervalMs: 500 });
      const dlqPost = offsets('order.created.dlq');
      const found = [];
      for (const [partition, end] of Object.entries(dlqPost)) {
        const start = dlqPre[partition] ?? 0;
        if (end <= start) continue;
        found.push(kafka('kafka-console-consumer.sh', [
          '--topic', 'order.created.dlq', '--partition', partition,
          '--offset', String(start), '--max-messages', String(end - start), '--timeout-ms', '5000',
        ], { allowFailure: true }) ?? '');
      }
      const landed = found.join('\n').includes(marker);
      const dlqDelta = depth(dlqPost) - depth(dlqBefore);
      record(results, landed ? 'PASS' : 'FAIL', 'injection: malformed payload reaches DLQ and group advances',
        `dlq +${dlqDelta}, marker ${landed ? 'found' : 'absent'}, ${activeGroups.length} groups advanced (${stalled.length} stalled earlier)`);
    } finally {
      // The Kafka outage restore is handled here so later injections see a broker.
      if (dependencyRows().find((r) => r.Service === 'kafka')?.State !== 'running') {
        compose(['start', 'kafka']);
        await healthyContainer('kafka');
      }
    }

    // --- 4. Redis down: keyed mutations refuse to proceed ---------------------
    const ordersBefore = Number(one(psql('ecom', `select count(*) from "order".orders where user_id = '${userId}'`)));
    await closeContainer('redis', async () => {
      const attempt = await checkout(`redis-down-${RUN}`);
      const ordersAfter = Number(one(psql('ecom', `select count(*) from "order".orders where user_id = '${userId}'`)));
      const refused = attempt.status >= 500 && ordersAfter === ordersBefore;
      record(results, refused ? 'PASS' : 'FAIL', 'injection: Redis-down checkout fails closed',
        `status ${attempt.status} ${attempt.text.slice(0, 120)}, orders ${ordersBefore}->${ordersAfter}`);
    });

    // --- 5. DB failure after capture -----------------------------------------
    const paymentsBefore = Number(one(psql('ecom', 'select count(*) from "order".payments')));
    try {
      pgInput(`
        CREATE OR REPLACE FUNCTION e2e_order_insert_fault() RETURNS trigger AS $$
        BEGIN
          IF NEW.shipping_address::text LIKE '%E2EDBFAULT${RUN}%' THEN
            RAISE EXCEPTION 'injected order insert failure';
          END IF;
          RETURN NEW;
        END; $$ LANGUAGE plpgsql;
        DROP TRIGGER IF EXISTS e2e_order_insert_fault_trigger ON "order".orders;
        CREATE TRIGGER e2e_order_insert_fault_trigger BEFORE INSERT ON "order".orders
          FOR EACH ROW EXECUTE FUNCTION e2e_order_insert_fault();
      `);
      dbTriggerCreated = true;
      const installed = Number(one(psql('ecom',
        `select count(*) from pg_trigger where tgname = 'e2e_order_insert_fault_trigger'`)));
      const attempt = await checkout(`db-fault-${RUN}`, { line1: `E2EDBFAULT${RUN} Street` });
      const paymentsAfter = Number(one(psql('ecom', 'select count(*) from "order".payments')));
      const rolledBack = installed === 1 && attempt.status >= 500 && paymentsAfter === paymentsBefore;
      record(results, rolledBack ? 'PASS' : 'FAIL',
        'injection: DB failure after capture leaves no orphan payment',
        `trigger ${installed}, status ${attempt.status} ${attempt.text.slice(0, 120)}, payments ${paymentsBefore}->${paymentsAfter}`);
    } finally {
      if (dbTriggerCreated) {
        pgInput(`DROP TRIGGER IF EXISTS e2e_order_insert_fault_trigger ON "order".orders;
                 DROP FUNCTION IF EXISTS e2e_order_insert_fault();`);
      }
    }
    const orphans = one(psql('ecom',
      `select count(*) from "order".payments p left join "order".orders o on o.id = p.order_id
        where o.id is null and p.status = 'captured'`));
    record(results, Number(orphans) === 0 ? 'PASS' : 'FAIL',
      'invariant: no captured payment without an order', `${orphans} orphan captured payments`);
  } catch (error) {
    console.error(`\nFAULT GATE ERROR: ${error.stack ?? error.message}`);
    record(results, 'FAIL', 'harness completed', error.message);
  } finally {
    return { results, running };
  }
}

function report(results) {
  const seen = new Set(results.map((result) => result.name));
  console.log('\n--- injection ledger ---');
  for (const name of NAMES) {
    const entry = results.find((item) => item.name === name);
    console.log(`${entry ? entry.status : 'NOT RUN'}  ${name}`);
  }
  for (const entry of results) {
    if (!NAMES.includes(entry.name)) console.log(`${entry.status}  ${entry.name}`);
  }
  const failures = results.filter((entry) => entry.status === 'FAIL').length;
  return failures > 0 ? 1 : 0;
}

try {
  const { results, running } = await main();
  await stopAll(running);
  process.exitCode = report(results);
} catch (error) {
  console.error(`FAULT GATE CRASHED: ${error.stack ?? error.message}`);
  process.exitCode = 1;
}
