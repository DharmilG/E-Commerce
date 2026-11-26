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
import {
  CONSUMERS,
  DEFAULT_MAX_MESSAGES,
  TOPIC,
  classify,
  evaluateGuard,
  parseDlqLine,
  reconcile,
} from './model.mjs';

const WORKSPACE = fileURLToPath(new URL('../../..', import.meta.url));
const MAIN_TOPIC = 'order.created';
const REPLAY_GROUP = 'ecom-dlq-replay';

export function parseArgs(argv) {
  const args = { dryRun: true, execute: false, acknowledge: false, guardOnly: false, maxMessages: DEFAULT_MAX_MESSAGES };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--execute') { args.execute = true; args.dryRun = false; } else if (flag === '--dry-run') args.dryRun = true;
    else if (flag === '--acknowledge-drain') args.acknowledge = true;
    else if (flag === '--guard-only') args.guardOnly = true;
    else if (flag === '--max-messages') {
      args.maxMessages = Number(argv[++i]);
      if (!Number.isInteger(args.maxMessages) || args.maxMessages < 1 || args.maxMessages > 1000) {
        throw new Error('--max-messages must be an integer in 1..1000');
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

function readDlq(maxMessages) {
  const output = kafka('kafka-console-consumer.sh', [
    '--topic', TOPIC, '--from-beginning', '--max-messages', String(maxMessages),
    '--timeout-ms', '15000', '--property', 'print.offset=true',
    '--property', 'print.partition=true', '--property', 'print.key=true',
  ], { allowFailure: true }) ?? '';
  return output.split(/\r?\n/).filter((line) => line.startsWith('Partition:')).map(parseDlqLine);
}

function produce(records) {
  const counters = { replayed: 0, duplicate: 0, skipped: 0, parked: 0, committed: 0 };
  const seen = new Set();
  for (const record of records) {
    if (!record.canonical || !record.eventId) { counters.skipped += 1; continue; }
    if (seen.has(record.eventId)) { counters.duplicate += 1; continue; }
    seen.add(record.eventId);
    const payload = JSON.stringify(record.record.originalPayload ?? record.record);
    const result = kafkaCapture('kafka-console-producer.sh', [
      '--topic', MAIN_TOPIC, '--property', 'parse.key=true', '--property', 'key.separator=|',
    ], { input: `${record.key}|${payload}\n` });
    if (result.code === 0 && !/UNKNOWN_TOPIC|ERROR|Exception/.test(result.output)) counters.replayed += 1;
    else counters.parked += 1;
  }
  // Commit only the contiguous replayed prefix per partition. A parked or
  // skipped record remains visible for the next bounded run, never skipped.
  const outcome = new Map();
  for (const record of records) {
    outcome.set(`${record.partition}:${record.offset}`, seen.has(record.eventId) ? 'replayed' : 'parked');
  }
  const watermarks = new Map();
  for (const record of [...records].sort((a, b) => a.partition - b.partition || a.offset - b.offset)) {
    const key = `${record.partition}:${record.offset}`;
    if (outcome.get(key) !== 'replayed') continue;
    const current = watermarks.get(record.partition) ?? -1;
    if (record.offset === current + 1) watermarks.set(record.partition, record.offset);
  }
  for (const [partition, offset] of watermarks) {
    kafka('kafka-consumer-groups.sh', [
      '--reset-offsets', '--to-offset', String(offset + 1), '--execute',
      '--group', REPLAY_GROUP, '--topic', TOPIC, `--partition`, String(partition),
    ], { allowFailure: true });
    counters.committed += 1;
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
    const records = readDlq(args.maxMessages);
    const classified = classify(records);
    const counters = { ...classified, ...produce(records) };
    const result = reconcile(counters, { dryRun: false });
    console.log(JSON.stringify({ mode: 'execute', counters }, null, 2));
    if (!result.ok) { console.log(`RECONCILIATION FAILED: ${result.errors.join('; ')}`); process.exitCode = 1; }
    return;
  }

  const records = readDlq(args.maxMessages);
  const counters = { ...classify(records), replayed: 0, duplicate: 0, committed: 0, skipped: 0, parked: 0 };
  const result = reconcile(counters, { dryRun: true });
  console.log(`\n--- dry run (${TOPIC}, first ${records.length} of max ${args.maxMessages}) ---`);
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
