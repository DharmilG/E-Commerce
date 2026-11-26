#!/usr/bin/env node
/**
 * inf-006 — bounded, reconciling replay for order.created.dlq.
 *
 *   pnpm dlq:replay:dry                 # default: classify only, no writes
 *   node scripts/dlq/replay.mjs --guard-only
 *   node scripts/dlq/replay.mjs --execute --acknowledge-drain   # needs approval
 *
 * Dry run reads at most --max-messages records, prints reconciled counters and
 * never produces or commits. Execute requires both flags and a green guard; it
 * is deliberately not run by any local gate.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { kafka, kafkaCapture } from '../kafka.mjs';
import { parseConsumerGroups } from '../observability/collect.mjs';
import {
  CONSUMERS,
  DEFAULT_MAX_MESSAGES,
  TOPIC,
  classify,
  commitWindows,
  evaluateGuard,
  parseDlqLine,
  reconcile,
} from './model.mjs';

const WORKSPACE = fileURLToPath(new URL('../../..', import.meta.url));
const MAIN_TOPIC = 'order.created';
const REPLAY_GROUP = 'ecom-dlq-replay';

export function parseArgs(argv) {
  const args = {
    dryRun: true, execute: false, acknowledge: false, guardOnly: false,
    discardLegacy: false, fromReplayOffset: false, maxMessages: DEFAULT_MAX_MESSAGES,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--execute') { args.execute = true; args.dryRun = false; } else if (flag === '--dry-run') args.dryRun = true;
    else if (flag === '--acknowledge-drain') args.acknowledge = true;
    else if (flag === '--discard-legacy') args.discardLegacy = true;
    else if (flag === '--from-replay-offset') args.fromReplayOffset = true;
    else if (flag === '--guard-only') args.guardOnly = true;
    else if (flag === '--max-messages') {
      args.maxMessages = Number(argv[++i]);
      if (!Number.isInteger(args.maxMessages) || args.maxMessages < 1 || args.maxMessages > 10_000) {
        throw new Error('--max-messages must be an integer in 1..10000');
      }
    } else throw new Error(`unknown argument ${flag}`);
  }
  return args;
}

/** Evidence is the compiled artifact actually started on this host, not source. */
export function collectEvidence() {
  const layout = {
    'cart-svc': ['dist/src/events/events.module.js', 'dist/events/events.module.js'],
    'catalog-svc': ['dist/src/events/events.module.js', 'dist/events/events.module.js'],
    'notify-svc': ['dist/consumer/events.module.js', 'dist/src/consumer/events.module.js'],
    'analytics-svc': ['dist/consumer/events.module.js', 'dist/src/consumer/events.module.js'],
  };
  return CONSUMERS.map((name) => {
    const dir = `${WORKSPACE}${name}/`;
    const pkg = JSON.parse(readFileSync(`${dir}package.json`, 'utf8'));
    const pin = pkg.dependencies?.['@ecom/messaging']
      ?? pkg.devDependencies?.['@ecom/messaging'] ?? '';
    const version = /\d+\.\d+\.\d+/.exec(pin)?.[0] ?? '0.0.0';
    const path = layout[name].map((candidate) => `${dir}${candidate}`).find((candidate) => {
      try { readFileSync(candidate); return true; } catch { return false; }
    });
    let source = '';
    try { source = path ? readFileSync(path, 'utf8') : ''; } catch { /* reported by guard */ }
    const budget = /RETRY_BUDGET_MS\s*=\s*([\d_]+)/.exec(source)?.[1];
    return {
      name, version, artifact: path ?? null,
      budgetMs: budget ? Number(budget.replaceAll('_', '')) : null,
      budgetBytes: Boolean(source && /retryBudgetMs:\s*RETRY_BUDGET_MS/.test(source)),
    };
  });
}

function partitionEnds() {
  const output = kafka('kafka-get-offsets.sh', ['--topic', TOPIC]);
  return new Map(output.split(/\r?\n/).filter(Boolean).map((line) => {
    const match = /^.+:(\d+):(\d+)$/.exec(line.trim());
    return [Number(match[1]), Number(match[2])];
  }));
}

function replayOffsets() {
  const rows = parseConsumerGroups(kafka('kafka-consumer-groups.sh', ['--describe', '--all-groups']));
  return new Map(rows
    .filter((row) => row.group === REPLAY_GROUP && row.topic === TOPIC)
    .map((row) => [row.partition, row.currentOffset ?? 0]));
}

/**
 * `--from-replay-offset` starts after the dedicated group's committed offsets,
 * so a post-drain dry run sees only unhandled records (zero when drained).
 */
function readDlq(maxMessages, fromReplayOffset = false) {
  const props = [
    '--property', 'print.offset=true', '--property', 'print.partition=true',
    '--property', 'print.key=true', '--timeout-ms', '15000',
  ];
  if (!fromReplayOffset) {
    const output = kafka('kafka-console-consumer.sh', [
      '--topic', TOPIC, '--from-beginning', '--max-messages', String(maxMessages), ...props,
    ], { allowFailure: true }) ?? '';
    return output.split(/\r?\n/).filter((line) => line.startsWith('Partition:')).map(parseDlqLine);
  }
  const offsets = replayOffsets();
  const ends = partitionEnds();
  const rows = [];
  let budget = maxMessages;
  for (const [partition, end] of ends) {
    if (budget <= 0) break;
    const start = offsets.get(partition) ?? 0;
    if (start >= end) continue;
    const take = Math.min(budget, end - start);
    const output = kafka('kafka-console-consumer.sh', [
      '--topic', TOPIC, '--partition', String(partition), '--offset', String(start),
      '--max-messages', String(take), ...props,
    ], { allowFailure: true }) ?? '';
    const parsed = output.split(/\r?\n/).filter((line) => line.startsWith('Partition:')).map(parseDlqLine);
    rows.push(...parsed);
    budget -= parsed.length;
  }
  return rows;
}

function topicDepth() {
  const output = kafka('kafka-get-offsets.sh', ['--topic', TOPIC]);
  return output.split(/\r?\n/).filter(Boolean).reduce((sum, line) => {
    const match = /^.+:\d+:(\d+)$/.exec(line.trim());
    return sum + (match ? Number(match[1]) : 0);
  }, 0);
}

/**
 * Settled records are safe to advance the dedicated replay group past. Legacy
 * envelopes are settled only with --discard-legacy: the operator explicitly
 * allowed destructive cleanup of records contracts 2.0 cannot replay.
 */
function drain(records, { discardLegacy }) {
  const counters = { replayed: 0, duplicate: 0, skipped: 0, parked: 0, committed: 0 };
  const settled = new Set();
  const seen = new Set();
  for (const record of records) {
    const key = `${record.partition}:${record.offset}`;
    if (record.canonical && record.eventId && seen.has(record.eventId)) {
      counters.duplicate += 1;
      settled.add(key);
      continue;
    }
    if (!record.canonical || !record.eventId) {
      counters.skipped += 1;
      if (discardLegacy) settled.add(key);
      continue;
    }
    seen.add(record.eventId);
    const payload = JSON.stringify(record.record.originalPayload ?? record.record);
    const result = kafkaCapture('kafka-console-producer.sh', [
      '--topic', MAIN_TOPIC, '--property', 'parse.key=true', '--property', 'key.separator=|',
    ], { input: `${record.key}|${payload}\n` });
    if (result.code === 0 && !/UNKNOWN_TOPIC|ERROR|Exception/.test(result.output)) {
      counters.replayed += 1;
      settled.add(key);
    } else {
      counters.parked += 1;
    }
  }
  const windows = commitWindows(records, settled);
  for (const [partition, { lastOffset, count }] of windows) {
    const result = kafkaCapture('kafka-consumer-groups.sh', [
      '--reset-offsets', '--to-offset', String(lastOffset + 1), '--execute',
      '--group', REPLAY_GROUP, '--topic', `${TOPIC}:${partition}`,
    ]);
    if (result.code === 0) counters.committed += count;
    else console.error(`offset commit failed for partition ${partition}: ${result.output.slice(0, 200)}`);
  }
  return counters;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const rows = collectEvidence();
  const guard = evaluateGuard(rows);
  console.log('--- bounded-ladder guard ---');
  for (const row of rows) {
    console.log(`${row.name}: messaging ${row.version}, retryBudgetMs ${row.budgetMs ?? 'absent'}, ` +
      `wired=${row.budgetBytes}, artifact=${row.artifact ? 'found' : 'missing'}`);
  }
  if (!guard.ok) {
    console.log('\nREFUSED: bounded ladder is not deployed everywhere:');
    for (const reason of guard.reasons) console.log(`  - ${reason}`);
    process.exitCode = 2;
    return;
  }
  console.log('guard PASS: all four consumers are on the bounded ladder');
  if (args.guardOnly) return;

  if (args.execute && !args.acknowledge) {
    console.log('REFUSED: --execute requires --acknowledge-drain (operator approval)');
    process.exitCode = 2;
    return;
  }
  if (args.execute) {
    const depthBefore = topicDepth();
    const records = readDlq(args.maxMessages);
    const classified = classify(records);
    const counters = { ...classified, ...drain(records, { discardLegacy: args.discardLegacy }) };
    const depthAfter = topicDepth();
    const result = reconcile(counters, { dryRun: false, discardLegacy: args.discardLegacy });
    console.log(JSON.stringify({
      mode: 'execute', discardLegacy: args.discardLegacy, depthBefore, depthAfter, counters,
    }, null, 2));
    console.log(`reconciliation: ${result.ok ? 'PASS' : `FAIL — ${result.errors.join('; ')}`}`);
    if (!result.ok) process.exitCode = 1;
    return;
  }

  const records = readDlq(args.maxMessages, args.fromReplayOffset);
  const counters = { ...classify(records), replayed: 0, duplicate: 0, committed: 0, skipped: 0, parked: 0 };
  const result = reconcile(counters, { dryRun: true });
  console.log(`\n--- dry run (${TOPIC}, ${args.fromReplayOffset ? 'after replay offsets' : 'from beginning'}, ${records.length} of max ${args.maxMessages}) ---`);
  console.log(JSON.stringify(counters, null, 2));
  console.log(`sample event ids: ${[...new Set(records.map((r) => r.eventId).filter(Boolean))].slice(0, 5).join(', ')}`);
  console.log(`reconciliation: ${result.ok ? 'PASS' : `FAIL — ${result.errors.join('; ')}`}`);
  if (!result.ok) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(`REPLAY TOOL ERROR: ${error.stack ?? error.message}`);
  process.exitCode = 1;
}
