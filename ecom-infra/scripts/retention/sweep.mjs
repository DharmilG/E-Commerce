#!/usr/bin/env node
/**
 * inf-008 retention sweep. One invocation per store; a scheduler supplies
 * `--store <id>` (see retention/crontab). Every sweep is safe to run twice.
 *
 *   node scripts/retention/sweep.mjs --dry-run
 *   node scripts/retention/sweep.mjs --store cart
 *   node scripts/retention/sweep.mjs            # all stores, in config order
 *
 * Runtime-dependent: needs the containers. The policy functions in
 * retention/config.mjs are covered by scripts/retention.test.mjs without one.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STORES, validateStores, postgresStatements, mongoScript } from '../../retention/config.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const docker = (args, options = {}) =>
  execFileSync('docker', args, { encoding: 'utf8', ...options }).trim();

/** Parse the CLI. Unknown flags fail rather than being silently ignored. */
export function parseArgs(argv) {
  const args = { stores: [], dryRun: false, batchSize: 1000, maxBatches: 100 };
  for (let i = 0; i < argv.length; i += 1) {
    switch (argv[i]) {
      case '--dry-run': args.dryRun = true; break;
      case '--store': {
        const value = argv[++i];
        if (!value) throw new Error('--store needs a value');
        args.stores.push(value);
        break;
      }
      case '--batch': args.batchSize = Number(argv[++i]); break;
      case '--max-batches': args.maxBatches = Number(argv[++i]); break;
      default: throw new Error(`unknown argument ${argv[i]}`);
    }
  }
  if (!Number.isInteger(args.batchSize) || args.batchSize < 1) throw new Error('batch must be a positive integer');
  if (!Number.isInteger(args.maxBatches) || args.maxBatches < 1) throw new Error('max-batches must be a positive integer');
  return args;
}

/** psql reports `DELETE n`; anything else is a failure, not a zero. */
export function deletedFromPsql(output) {
  const match = /DELETE\s+(\d+)/.exec(output);
  if (!match) throw new Error(`unexpected psql delete result: ${output}`);
  return Number(match[1]);
}

function runPostgres(store, batchSize, maxBatches) {
  let total = 0;
  const user = process.env.POSTGRES_USER ?? 'ecom';
  for (const statement of postgresStatements(store, batchSize)) {
    if (statement.startsWith('CREATE INDEX')) {
      docker(['exec', 'ecom-pg', 'psql', '-U', user, '-d', 'ecom', '-tAc', statement]);
      continue;
    }
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const out = docker(['exec', 'ecom-pg', 'psql', '-U', user, '-d', 'ecom', '-tAc', statement]);
      const count = deletedFromPsql(out);
      total += count;
      if (count < batchSize) break;
    }
  }
  return total;
}

function runMongo(store, batchSize, maxBatches) {
  const script = mongoScript(store, batchSize);
  let total = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const out = JSON.parse(docker(['exec', 'ecom-mongo', 'mongosh', '--quiet', '--eval', script]));
    total += out.deletedCount;
    if (out.deletedCount < batchSize) break;
  }
  return total;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const errors = validateStores();
  if (errors.length) throw new Error(errors.join('\n'));

  const byId = new Map(STORES.map((store) => [store.id, store]));
  for (const id of args.stores) {
    if (!byId.has(id)) throw new Error(`unknown store ${id}`);
  }
  const selected = args.stores.length ? args.stores.map((id) => byId.get(id)) : STORES;

  for (const store of selected) {
    if (args.dryRun) {
      const plan = store.kind === 'postgres'
        ? postgresStatements(store, args.batchSize).join('\n')
        : mongoScript(store, args.batchSize);
      console.log(`--- ${store.id} (${store.kind}) ---\n${plan}`);
      continue;
    }
    const deleted = store.kind === 'postgres'
      ? runPostgres(store, args.batchSize, args.maxBatches)
      : runMongo(store, args.batchSize, args.maxBatches);
    console.log(`${store.id}: pruned ${deleted} row(s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

export { ROOT };
