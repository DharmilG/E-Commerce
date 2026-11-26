#!/usr/bin/env node
/**
 * Shared plumbing for the live event-flow harness (tst-001).
 *
 * This module owns side effects only: compose/docker calls, service process
 * control and bounded waits. The decisions (what counts as a pass, what is a
 * skip, what must fail the run) live in flow.mjs and the small pure helpers
 * below are covered by e2e.test.mjs without a running stack.
 */
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const WORKSPACE = fileURLToPath(new URL('../../..', import.meta.url));

/** notify's .env.example ships a different key than auth accepts; use the real one. */
const AUTH_INTERNAL_KEY = (() => {
  try {
    const text = readFileSync(new URL('../../../auth-svc/.env', import.meta.url), 'utf8');
    return /^INTERNAL_SERVICE_KEY=(.*)$/m.exec(text)?.[1]?.trim() ?? '';
  } catch {
    return '';
  }
})();
export const RESTART_REASONS = Object.freeze({
  docker: 'Docker daemon is not reachable',
  compose: 'one or more compose dependencies are down',
  topics: 'Kafka topics are not provisioned',
});

/** One subprocess, no shell: SQL and JSON never pass through a command line parser. */
export function docker(args, options = {}) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    cwd: ROOT,
    ...options,
  }).trim();
}

export const compose = (args) => docker(['compose', ...args]);

export function psql(database, sql) {
  return docker([
    'exec', 'ecom-pg', 'psql', '-U', process.env.POSTGRES_USER ?? 'ecom',
    '-d', database, '-tAc', sql,
  ]);
}

/** Apply a service's own migration verbatim, through psql stdin (read-only on disk). */
export function applySqlFile(database, path) {
  return docker(['exec', '-i', 'ecom-pg', 'psql', '-U', process.env.POSTGRES_USER ?? 'ecom',
    '-d', database, '-f', '-'], { input: readFileSync(path, 'utf8') });
}

export function mongosh(script) {
  return docker(['exec', 'ecom-mongo', 'mongosh', '--quiet', '--eval', script]);
}

/** Boto3 inside LocalStack: no host AWS CLI, no credentials on the host. */
export function sqs(program) {
  return JSON.parse(docker(['exec', '-i', 'ecom-localstack', 'python3', '-'], { input: program }));
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Bounded poll. A timeout is a thrown error, never a silent pass: the caller
 * decides whether that error becomes FAIL or SKIP.
 */
export async function waitFor(label, read, {
  timeoutMs = 30_000,
  intervalMs = 500,
  until = (value) => Boolean(value),
} = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (until(last)) return last;
    await sleep(intervalMs);
  }
  throw new Error(`${label} did not become true within ${timeoutMs}ms (last: ${JSON.stringify(last) ?? 'none'})`);
}

/** Compose truth, not a port ping: "up" must mean "healthy". */
export function dependencyRows() {
  const raw = compose(['ps', '--all', '--format', 'json']);
  return raw.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

export const DEPENDENCIES = ['postgres', 'redis', 'mongo', 'kafka', 'localstack', 'mailpit'];

export function missingDependencies(rows) {
  const byService = new Map(rows.map((row) => [row.Service, row]));
  return DEPENDENCIES.filter((name) => {
    const row = byService.get(name);
    return !row || row.State !== 'running' || (row.Health && row.Health !== 'healthy');
  });
}

/** Require a healthy stack; optionally run compose up first. */
export function ensureDependencies({ allowUp = true } = {}) {
  // Test-only switch: proves the SKIP path without stopping a shared stack.
  if (process.env.E2E_FORCE_STACK_DOWN === '1') {
    return { ok: false, reason: RESTART_REASONS.compose, detail: 'forced by E2E_FORCE_STACK_DOWN' };
  }
  let rows;
  try {
    rows = dependencyRows();
  } catch (error) {
    return { ok: false, reason: RESTART_REASONS.docker, detail: error.message.split('\n')[0] };
  }
  let missing = missingDependencies(rows);
  if (missing.length && allowUp) {
    try {
      compose(['up', '-d']);
      rows = dependencyRows();
      missing = missingDependencies(rows);
    } catch (error) {
      return { ok: false, reason: RESTART_REASONS.compose, detail: error.message.split('\n')[0] };
    }
  }
  if (missing.length) {
    return { ok: false, reason: RESTART_REASONS.compose, detail: `unhealthy: ${missing.join(', ')}` };
  }
  return { ok: true, rows };
}

/**
 * The seven processes the chain needs. CMS and import are deliberately absent:
 * neither publishes order.created nor consumes any of its downstream topics.
 * Env overrides are applied on top of the process environment; dotenv in each
 * service does not overwrite variables that are already set.
 */
export const SERVICES = Object.freeze([
  { name: 'auth', dir: 'auth-svc', port: 4010 },
  { name: 'catalog', dir: 'catalog-svc', port: 4020, env: { KAFKA_BROKERS: 'localhost:9092' } },
  { name: 'cart', dir: 'cart-svc', port: 4030 },
  { name: 'order', dir: 'order-svc', port: 4040 },
  { name: 'analytics', dir: 'analytics-svc', port: 4060, env: {
    MONGODB_URI: 'mongodb://127.0.0.1:27018/ecom_analytics?replicaSet=rs0&directConnection=true',
    KAFKA_BROKERS: 'localhost:9092',
  } },
  { name: 'notify', dir: 'notify-svc', port: 4080, env: {
    DATABASE_URL: 'postgresql://ecom:ecom-dev-only@localhost:5433/ecom',
    KAFKA_BROKERS: 'localhost:9092',
    SQS_ENDPOINT: 'http://localhost:4566',
    AWS_ENDPOINT_URL: 'http://localhost:4566',
    NOTIFY_INTERNAL_SERVICE_KEY: AUTH_INTERNAL_KEY,
    SQS_TASKS_ENABLED: 'true',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    SMTP_FROM: 'no-reply@example.com',
    AWS_ACCESS_KEY_ID: 'test',
    AWS_SECRET_ACCESS_KEY: 'test',
    AWS_REGION: 'us-east-1',
  } },
  { name: 'search', dir: 'search-svc', port: 4090 },
]);

/** dist is gitignored in every service repo; building never edits tracked files. */
export function buildIfNeeded(spec) {
  const dir = fileURLToPath(new URL(`../../../${spec.dir}/`, import.meta.url));
  // tsconfig with `rootDir` omitted compiles to dist/src/main.js; the others
  // emit dist/main.js. Both layouts exist in this polyrepo.
  const candidates = ['dist/main.js', 'dist/src/main.js', 'dist/main'].map((p) =>
    fileURLToPath(new URL(`../../../${spec.dir}/${p}`, import.meta.url)));
  if (!candidates.some(existsSync)) {
    // pnpm is a PowerShell shim here; cmd /c is the only portable way to
    // reach it from execFileSync without invoking a shell for every other call.
    if (process.platform === 'win32') {
      execFileSync('cmd', ['/c', 'pnpm', 'build'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    } else {
      execFileSync('pnpm', ['build'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    }
  }
  return candidates.find(existsSync);
}

export async function healthy(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

/** Spawn the compiled entrypoint directly so teardown kills one known PID. */
export function launch(spec, entrypoint) {
  const dir = fileURLToPath(new URL(`../../../${spec.dir}/`, import.meta.url));
  const logDir = fileURLToPath(new URL('../../.tmp/e2e/', import.meta.url));
  mkdirSync(logDir, { recursive: true });
  const log = fileURLToPath(new URL(`../../.tmp/e2e/${spec.name}.log`, import.meta.url));
  // spawn needs an open fd, not an unopened WriteStream (fd null).
  const fd = openSync(log, 'a');
  // Some service manifests omit transitive runtime deps that Nest's
  // ValidationPipe requires. Sibling node_modules resolve them without
  // modifying any service repo.
  const siblingModules = ['auth-svc', 'catalog-svc', 'cart-svc', 'order-svc', 'search-svc']
    .map((name) => fileURLToPath(new URL(`../../../${name}/node_modules`, import.meta.url)));
  const nodePath = siblingModules.join(process.platform === 'win32' ? ';' : ':');
  const child = spawn(process.execPath, [
    '--import', new URL('./preload.mjs', import.meta.url).href, entrypoint,
  ], {
    cwd: dir,
    env: { ...process.env, NODE_PATH: nodePath, ...(spec.env ?? {}) },
    stdio: ['ignore', fd, fd],
    windowsHide: true,
  });
  return { spec, child, fd, log };
}

export async function stopAll(running) {
  const tasks = running.map(async ({ child, fd }) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32') {
      await new Promise((resolve) => {
        const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
        killer.on('exit', resolve);
        killer.on('error', resolve);
      });
    } else {
      child.kill('SIGTERM');
    }
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      sleep(3000),
    ]);
    closeSync(fd);
  });
  await Promise.all(tasks);
}

/** Parse colon-separated Kafka offsets into a single depth number. */
export function offsetDepth(text) {
  return text.split(/\r?\n/).filter(Boolean).reduce((sum, line) => {
    const match = /^.+:\d+:(\d+)$/.exec(line.trim());
    return sum + (match ? Number(match[1]) : 0);
  }, 0);
}

/**
 * Developer mode tolerates a skipped stack; CI mode does not. A NOT RUN is as
 * bad as a SKIP in CI because no assertion covered it. Kept pure for tests.
 */
export function strictExitCode(results, { requireLive = false, expected = [] } = {}) {
  const seen = new Set(results.map((result) => result.name));
  const failures = results.filter((result) => result.status === 'FAIL').length;
  const skips = results.filter((result) => result.status === 'SKIP').length;
  const notRun = expected.filter((name) => !seen.has(name)).length;
  if (failures > 0) return 1;
  if (requireLive && (skips > 0 || notRun > 0)) return 1;
  return 0;
}

/** A result line is PASS, FAIL or SKIP; nothing is counted twice. */
export function record(results, status, name, detail = '', { silent = false } = {}) {
  const entry = { status, name, detail };
  results.push(entry);
  if (!silent) console.log(`${status}  ${name}${detail ? ` — ${detail}` : ''}`);
  return entry;
}
