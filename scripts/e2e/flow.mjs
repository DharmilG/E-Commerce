#!/usr/bin/env node
/**
 * tst-001 — one command for the real checkout -> events -> consumers flow.
 *
 *   pnpm e2e:flow                 # ensure compose up, run, stop the services
 *   pnpm e2e:flow -- --no-up      # skip with a reason if the stack is down
 *   pnpm e2e:flow -- --keep-services
 *
 * Every downstream effect is asserted separately and by id, so a passing run
 * cannot hide a missing event, a second side effect or a dead letter. The harness
 * starts only the seven service processes the chain needs; compose dependencies
 * are checked (and by default ensured) first.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { kafka, kafkaCapture, listTopics } from '../kafka.mjs';
import { parseConsumerGroups } from '../observability/collect.mjs';
import {
  SERVICES,
  applySqlFile,
  buildIfNeeded,
  ensureDependencies,
  healthy,
  launch,
  mongosh,
  offsetDepth,
  psql,
  record,
  sleep,
  strictExitCode,
  stopAll,
  waitFor,
} from './support.mjs';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1';
const TIMEOUT = Number(process.env.E2E_TIMEOUT_MS ?? 45_000);
const RUN = randomUUID().slice(0, 8);

const ASSERTION_NAMES = [
  'compose dependencies healthy',
  'kafka topics provisioned',
  'service: auth', 'service: catalog', 'service: cart', 'service: order',
  'service: analytics', 'service: notify', 'service: search',
  'setup: notify schema migrated',
  'seed: product has stock',
  'event: product.updated published',
  'search: product document indexed',
  'cart: active cart created',
  'checkout: order confirmed with captured payment',
  'event: order.created published in order outbox',
  'event: order.created observed by cart-svc',
  'event: order.created observed by catalog-svc',
  'event: order.created observed by notify-svc',
  'event: order.created observed by analytics-svc',
  'cart: cart converted once',
  'catalog: stock reservation committed once',
  'notify: email job written once',
  'notify: email delivered to Mailpit',
  'analytics: order fact written once',
  'duplicate delivery: no second side effect',
  'dlq: no new dead letters from this run',
];

class FlowError extends Error {}

function args() {
  const parsed = {
    up: true,
    keepServices: false,
    // CI sets this so a skipped dependency can never be mistaken for a green gate.
    requireLive: process.env.E2E_REQUIRE_LIVE === '1',
  };
  for (const flag of process.argv.slice(2)) {
    if (flag === '--no-up') parsed.up = false;
    else if (flag === '--keep-services') parsed.keepServices = true;
    else if (flag === '--require-live') parsed.requireLive = true;
    else throw new Error(`unknown argument ${flag}`);
  }
  return parsed;
}

const PORT = { auth: 4010, catalog: 4020, cart: 4030, order: 4040, analytics: 4060, notify: 4080, search: 4090 };

async function api(method, path, { service, token, body, headers: extra = {}, expect = 200 } = {}) {
  const headers = { ...extra };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}:${PORT[service]}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  if (response.status !== expect) {
    throw new Error(`${method} ${path} -> ${response.status} (wanted ${expect}): ${text.slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : null;
}

const one = (output) => output.split('\n').map((line) => line.trim()).filter(Boolean)[0] ?? '';

async function startServices(results, running) {
  for (const spec of SERVICES) {
    try {
      const entrypoint = buildIfNeeded(spec);
      const process = launch(spec, entrypoint);
      running.push(process);
      await waitFor(`${spec.name} health`, () => healthy(`${BASE}:${spec.port}/health`), {
        timeoutMs: TIMEOUT,
        intervalMs: 400,
      });
      record(results, 'PASS', `service: ${spec.name}`, `:${spec.port}/health`);
    } catch (error) {
      record(results, 'FAIL', `service: ${spec.name}`, error.message);
      throw new FlowError(`service ${spec.name} did not start`);
    }
  }
}

/**
 * Kafka's AdminClient CLI occasionally exits non-zero with a transient
 * "Connection to node -1" warning. These are read-only polls inside waitFor,
 * so retry briefly instead of failing an otherwise healthy run.
 */
async function kafkaRead(tool, args, attempts = 5) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = kafkaCapture(tool, args);
    if (result.code === 0) return result.output;
    await sleep(300);
  }
  throw new Error(`${tool} failed after ${attempts} attempts`);
}

async function dlqDepths() {
  const registry = JSON.parse(readFileSync(new URL('../../observability/topics.json', import.meta.url), 'utf8'));
  const out = {};
  for (const { name } of registry.topics) {
    out[`${name}.dlq`] = offsetDepth(await kafkaRead('kafka-get-offsets.sh', ['--topic', `${name}.dlq`]));
  }
  return out;
}

/** Sum committed offsets for every partition of one topic and group. */
async function groupOffset(group, topic) {
  // Kafka's CLI rejects `--describe --topic`; parse all groups and filter, as
  // the observability collector already does.
  const output = await kafkaRead('kafka-consumer-groups.sh', ['--describe', '--all-groups']);
  const rows = parseConsumerGroups(output);
  return rows
    .filter((row) => row.group === group && row.topic === topic)
    .reduce((sum, row) => sum + (row.currentOffset ?? 0), 0);
}

async function main() {
  const flags = args();
  const results = [];
  const running = [];
  let exitCode = 0;

  try {
    const deps = ensureDependencies({ allowUp: flags.up });
    if (!deps.ok) {
      record(results, 'SKIP', 'compose dependencies healthy', `${deps.reason} (${deps.detail})`);
      console.log('\nSKIPPED: stack is down; no flow was attempted.');
      return { results, exitCode: 0, flags, running };
    }
    record(results, 'PASS', 'compose dependencies healthy', 'six containers running and healthy');

    const topics = listTopics();
    const required = ['order.created', 'order.created.dlq', 'product.updated', 'cart.updated'];
    const absent = required.filter((topic) => !topics.includes(topic));
    if (absent.length) {
      record(results, 'SKIP', 'kafka topics provisioned', `missing ${absent.join(', ')}`);
      return { results, exitCode: 0, flags, running };
    }
    record(results, 'PASS', 'kafka topics provisioned', `${required.length} required topics present`);

    // Service groups are shared with earlier runs. Rebase them to the current
    // log end while every group is empty, so this run's assertions describe
    // only events produced after this point, not a stale backlog. Each topic is
    // named explicitly: `--all-topics` can leave a partition without a committed
    // offset, and a fresh consumer starting at that partition misses this run's
    // event (the analytics flake this fixes).
    const registry = JSON.parse(readFileSync(new URL('../../observability/topics.json', import.meta.url), 'utf8'));
    for (const group of ['cart-svc', 'catalog-svc', 'notify-svc', 'analytics-svc']) {
      const groupTopics = registry.topics.filter((topic) => topic.consumers.includes(group)).map((topic) => topic.name);
      if (!groupTopics.length) continue;
      kafka('kafka-consumer-groups.sh', [
        '--reset-offsets', '--to-latest', '--execute', '--group', group,
        ...groupTopics.flatMap((name) => ['--topic', name]),
      ], { allowFailure: true });
    }
    const dlqBefore = await dlqDepths();

    await startServices(results, running);

    // notify-svc does not create its own schema at boot; its shipped migration
    // is the source of truth, so apply it verbatim and idempotently here.
    applySqlFile('ecom', fileURLToPath(new URL(
      '../../../notify-svc/db/001-notify-schema.sql', import.meta.url)));
    record(results, 'PASS', 'setup: notify schema migrated', 'notify.email_logs + processed_events');

    // --- seed ----------------------------------------------------------------
    const email = `e2e-${RUN}@ecom.test`;
    const password = 'E2ePass2026!';
    await api('POST', '/api/v1/auth/register', {
      service: 'auth', body: { email, password, firstName: 'Flow', lastName: 'Runner' }, expect: 201,
    });
    // Only this harness' throwaway account is granted admin, so the catalog
    // PATCH below goes through the same admin path an operator would use.
    psql('ecom', `INSERT INTO auth.user_roles (user_id, role_id)
      SELECT u.id, r.id FROM auth.users u, auth.roles r
      WHERE u.email = '${email}' AND r.slug = 'admin'
      ON CONFLICT DO NOTHING;`);
    const session = await api('POST', '/api/v1/auth/login', { service: 'auth', body: { email, password } });
    const token = session.accessToken;
    if (!(session.user?.roles ?? []).includes('admin')) {
      throw new FlowError(`seed account lacks admin role: ${JSON.stringify(session.user?.roles)}`);
    }

    const productId = randomUUID();
    const sku = `E2E-FLOW-${RUN}`;
    psql('ecom', `INSERT INTO catalog.products (id, sku, name, slug, price, stock, status)
      VALUES ('${productId}', '${sku}', 'Flow harness product ${RUN}', '${sku.toLowerCase()}', 42.00, 7, 'active');`);
    const stock = one(psql('ecom', `select stock from catalog.products where id = '${productId}'`));
    if (stock !== '7') throw new FlowError(`seeded stock is ${stock}, expected 7`);
    record(results, 'PASS', 'seed: product has stock', `${sku} stock=${stock}`);

    // Admin PATCH writes product.updated into catalog.outbox in the same
    // transaction as the product change; the relay publishes it, search indexes it.
    await api('PATCH', `/api/v1/catalog/products/${productId}`, {
      service: 'catalog', token, body: { name: `Flow harness product ${RUN} (indexed)` },
    });
    await waitFor('product.updated outbox', () => one(psql('ecom',
      `select status from catalog.outbox where event_type = 'product.updated' and aggregate_id = '${productId}' order by created_at desc limit 1`)),
    { timeoutMs: TIMEOUT, until: (status) => status === 'published' });
    record(results, 'PASS', 'event: product.updated published', `outbox event for ${productId}`);

    await waitFor('search document', () => one(psql('ecom',
      `select count(*) from search.search_documents where document_type = 'product' and id = '${productId}'`)),
    { timeoutMs: TIMEOUT, until: (count) => Number(count) >= 1 });
    record(results, 'PASS', 'search: product document indexed', `search_documents id=${productId}`);

    // --- cart + checkout -----------------------------------------------------
    const cart = await api('POST', '/api/v1/cart/items', {
      service: 'cart', token,
      headers: { 'x-idempotency-key': `cart-${RUN}` },
      body: { productId, qty: 1 }, expect: 201,
    });
    void cart;
    await waitFor('active cart', () => one(psql('ecom',
      `select count(*) from cart.carts where user_id = (select id from auth.users where email = '${email}') and status = 'active'`)),
    { timeoutMs: TIMEOUT, until: (count) => Number(count) === 1 });
    record(results, 'PASS', 'cart: active cart created', email);

    const address = {
      line1: '1 Flow Street', city: 'San Francisco', state: 'CA', postalCode: '94103', country: 'US',
    };
    const order = await api('POST', '/api/v1/checkout', {
      service: 'order', token,
      body: {
        items: [{ productId, qty: 1 }],
        shippingAddress: address,
        billingAddress: address,
        payment: { provider: 'mock' },
      },
      headers: { 'x-idempotency-key': `flow-${RUN}` },
      expect: 201,
    });
    const orderId = order.orderId;
    if (!orderId) throw new FlowError(`checkout response has no orderId: ${JSON.stringify(order)}`);
    const paymentStatus = one(psql('ecom',
      `select status from "order".payments where order_id = '${orderId}' order by created_at desc limit 1`));
    if (paymentStatus !== 'captured') throw new FlowError(`payment status ${paymentStatus}, expected captured`);
    record(results, 'PASS', 'checkout: order confirmed with captured payment', `${orderId} / ${paymentStatus}`);

    // --- order.created fan-out -----------------------------------------------
    const envelopeText = await waitFor('order.created outbox', () => one(psql('ecom',
      `select coalesce(envelope::text, '') from "order".outbox
        where event_type = 'order.created' and aggregate_id = '${orderId}' order by created_at desc limit 1`)),
    { timeoutMs: TIMEOUT, until: (text) => text.startsWith('{') });
    const envelope = JSON.parse(envelopeText);
    const eventId = envelope.id;
    await waitFor('order.created published', () => one(psql('ecom',
      `select status from "order".outbox where event_id = '${eventId}'`)),
    { timeoutMs: TIMEOUT, until: (status) => status === 'published' });
    record(results, 'PASS', 'event: order.created published in order outbox', `event ${eventId}`);

    const consumers = [
      ['cart-svc', 'cart', 'cart: cart converted once',
        `select count(*) from cart.carts where status = 'converted' and user_id = (select id from auth.users where email = '${email}')`],
      ['catalog-svc', 'catalog', 'catalog: stock reservation committed once',
        `select count(*) from catalog.stock_reservations where order_id = '${orderId}' and status = 'committed'`],
      ['notify-svc', 'notify', 'notify: email job written once',
        `select count(*) from notify.email_logs where idempotency_key = 'event:${eventId}'`],
    ];
    for (const [group, schema, name, sql] of consumers) {
      await waitFor(`${group} claim`, () => one(psql('ecom',
        schema === 'notify'
          ? `select count(*) from notify.processed_events where event_id = '${eventId}'`
          : `select count(*) from ${schema}.processed_events where event_id = '${eventId}' AND topic = 'order.created'`)),
      { timeoutMs: TIMEOUT, until: (count) => Number(count) >= 1 });
      record(results, 'PASS', `event: order.created observed by ${group}`, `processed_events ${eventId}`);

      await waitFor(name, () => one(psql('ecom', sql)),
        { timeoutMs: TIMEOUT, until: (count) => Number(count) === 1 });
      record(results, 'PASS', name, `exactly one row for ${orderId}`);
    }
    await waitFor('analytics claim', () => JSON.parse(mongosh(
      `print(JSON.stringify(db.getSiblingDB('ecom_analytics').processed_events.countDocuments({eventId: '${eventId}'})))`,
    )), { timeoutMs: TIMEOUT, until: (count) => Number(count) === 1 });
    record(results, 'PASS', 'event: order.created observed by analytics-svc', `processed_events ${eventId}`);
    await waitFor('analytics fact', () => JSON.parse(mongosh(
      `print(JSON.stringify(db.getSiblingDB('ecom_analytics').order_events.countDocuments({orderId: '${orderId}'})))`,
    )), { timeoutMs: TIMEOUT, until: (count) => Number(count) === 1 });
    record(results, 'PASS', 'analytics: order fact written once', `ecom_analytics.order_events orderId=${orderId}`);

    await waitFor('Mailpit delivery', async () => {
      const response = await fetch('http://127.0.0.1:8025/api/v1/messages?limit=50');
      const body = await response.json();
      return (body.messages ?? []).filter((message) =>
        (message.Subject ?? '').includes(orderId) || JSON.stringify(message).includes(orderId)).length;
    }, { timeoutMs: TIMEOUT, until: (count) => Number(count) >= 1 });
    record(results, 'PASS', 'notify: email delivered to Mailpit', `order ${orderId} found in messages`);

    // --- duplicate delivery: same envelope, no second side effect ------------
    const sideEffectCounts = () => ({
      cart: one(psql('ecom', `select count(*) from cart.carts where status = 'converted' and user_id = (select id from auth.users where email = '${email}')`)),
      catalog: one(psql('ecom', `select count(*) from catalog.stock_reservations where order_id = '${orderId}' and status = 'committed'`)),
      notify: one(psql('ecom', `select count(*) from notify.email_logs where idempotency_key = 'event:${eventId}'`)),
      analytics: mongosh(`print(JSON.stringify(db.getSiblingDB('ecom_analytics').order_events.countDocuments({orderId: '${orderId}'})))`),
    });
    const before = sideEffectCounts();
    const groupOffsetsBefore = {};
    for (const [group] of consumers) groupOffsetsBefore[group] = await groupOffset(group, 'order.created');
    const produced = kafkaCapture('kafka-console-producer.sh', [
      '--topic', 'order.created', '--property', 'parse.key=true', '--property', 'key.separator=|',
    ], { input: `${orderId}|${JSON.stringify(envelope)}\n` });
    if (produced.code !== 0 || /ERROR|Exception|UNKNOWN_TOPIC/.test(produced.output)) {
      throw new FlowError(`duplicate produce failed: ${produced.output.slice(0, 300)}`);
    }
    await waitFor('duplicate offsets consumed', async () => {
      for (const [group] of consumers) {
        if (!((await groupOffset(group, 'order.created')) > groupOffsetsBefore[group])) return false;
      }
      return true;
    }, { timeoutMs: TIMEOUT, intervalMs: 500 });
    const after = sideEffectCounts();
    const changed = Object.keys(before).filter((key) => before[key] !== after[key]);
    if (changed.length) {
      record(results, 'FAIL', 'duplicate delivery: no second side effect',
        `${changed.join(', ')} changed: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
      throw new FlowError('duplicate delivery caused a second side effect');
    }
    record(results, 'PASS', 'duplicate delivery: no second side effect', JSON.stringify(after));

    // --- dead letters --------------------------------------------------------
    const dlqAfter = await dlqDepths();
    const grown = Object.keys(dlqBefore).filter((topic) => dlqAfter[topic] > dlqBefore[topic]);
    if (grown.length) {
      record(results, 'FAIL', 'dlq: no new dead letters from this run',
        grown.map((topic) => `${topic} ${dlqBefore[topic]}->${dlqAfter[topic]}`).join(', '));
      throw new FlowError('new dead letters appeared during the flow');
    }
    record(results, 'PASS', 'dlq: no new dead letters from this run', JSON.stringify(dlqAfter));

    exitCode = 0;
  } catch (error) {
    if (!(error instanceof FlowError)) {
      console.error(`\nHARNESS ERROR: ${error.stack ?? error.message}`);
      record(results, 'FAIL', 'harness completed', error.message);
    }
    exitCode = 1;
  } finally {
    return { results, exitCode, flags, running };
  }
}

function report(results, requireLive) {
  const seen = new Set(results.map((result) => result.name));
  const counts = { PASS: 0, FAIL: 0, SKIP: 0 };
  for (const result of results) counts[result.status] += 1;
  const notRun = ASSERTION_NAMES.filter((name) => !seen.has(name)).length;
  console.log('\n--- assertion ledger ---');
  for (const name of ASSERTION_NAMES) {
    const result = results.find((entry) => entry.name === name);
    console.log(`${result ? result.status : 'NOT RUN'}  ${name}`);
  }
  for (const result of results) {
    if (!seen.has(result.name) || !ASSERTION_NAMES.includes(result.name)) {
      console.log(`${result.status}  ${result.name}`);
    }
  }
  console.log(`\n${counts.PASS} pass, ${counts.FAIL} fail, ${counts.SKIP} skip, ${notRun} not run`);
  const code = strictExitCode(results, { requireLive, expected: ASSERTION_NAMES });
  console.log(requireLive
    ? `require-live: ${code === 0 ? 'PASS — no SKIP or NOT RUN' : 'FAIL — SKIP/NOT RUN cannot pass CI'}`
    : 'developer mode: SKIP exits 0 with a printed reason');
  return code;
}

try {
  const { results, flags, running } = await main();
  if (flags.keepServices) console.log('services left running (--keep-services)');
  else await stopAll(running);
  process.exitCode = report(results, flags.requireLive);
} catch (error) {
  console.error(`HARNESS CRASHED: ${error.stack ?? error.message}`);
  process.exitCode = 1;
}
