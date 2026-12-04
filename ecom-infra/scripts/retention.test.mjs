/** Local, stack-free tests for the inf-008 retention policy. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STORES, TOPIC_RETENTION_DAYS, validateStores, cutoffMs, isPrunable,
  postgresStatements, mongoScript,
} from '../retention/config.mjs';
import { parseArgs, deletedFromPsql } from './retention/sweep.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-25T12:00:00Z');

test('policy covers one entry per store and matches topic retention', () => {
  assert.deepEqual(validateStores(), []);
  assert.equal(STORES.length, 8);
  assert.equal(new Set(STORES.map((store) => store.id)).size, 8);
  assert.equal(TOPIC_RETENTION_DAYS['order.created'], 30);
  assert.equal(TOPIC_RETENTION_DAYS['page.viewed'], 3);
});

test('a window shorter than the topic retention is rejected', () => {
  const bad = [{ id: 'x', kind: 'postgres', schema: 'x', tables: [{ table: 't', column: 'published_at', indexName: 'i', topics: ['order.created'], retentionDays: 7 }] }];
  assert.ok(validateStores(bad).some((error) => error.includes('shorter than topic retention')));
});

test('cutoff is exactly the retention window before now', () => {
  assert.equal(cutoffMs(7, NOW), NOW - 7 * 86400 * 1000);
  assert.equal(cutoffMs(30, NOW), NOW - 30 * 86400 * 1000);
});

test('backdated row is pruned, recent row survives, second pass is empty', () => {
  const cutoff = cutoffMs(7, NOW);
  const rows = [
    { status: 'published', published_at: '2026-11-01T00:00:00Z' },
    { status: 'published', published_at: '2026-11-24T00:00:00Z' },
    { status: 'pending', published_at: '2026-11-01T00:00:00Z' },
    { status: 'failed', published_at: '2026-11-01T00:00:00Z' },
  ];
  const first = rows.filter((row) => isPrunable(row, cutoff));
  assert.equal(first.length, 1);
  const remaining = rows.filter((row) => !first.includes(row));
  assert.equal(remaining.filter((row) => isPrunable(row, cutoff)).length, 0);
});

test('processed_events rows prune by processed_at without a status column', () => {
  const cutoff = cutoffMs(30, NOW);
  assert.equal(isPrunable({ processed_at: '2026-10-01T00:00:00Z' }, cutoff), true);
  assert.equal(isPrunable({ processed_at: '2026-11-24T00:00:00Z' }, cutoff), false);
});

test('postgres statements are index-backed, bounded and published-only', () => {
  const cart = STORES.find((store) => store.id === 'cart');
  const statements = postgresStatements(cart, 500);
  assert.equal(statements.length, 4);
  assert.match(statements[0], /CREATE INDEX IF NOT EXISTS idx_outbox_published ON "cart"\."outbox" \(published_at\) WHERE status = 'published'/);
  assert.match(statements[1], /WHERE published_at < \(now\(\) - interval '7 days'\) AND status = 'published'/);
  assert.match(statements[1], /LIMIT 500/);
  assert.match(statements[2], /CREATE INDEX IF NOT EXISTS idx_cart_processed_events_processed_at/);
  assert.match(statements[3], /processed_at < \(now\(\) - interval '30 days'\)/);
  assert.match(statements[3], /DELETE FROM "cart"\."processed_events" WHERE event_id IN \(SELECT event_id FROM/);
  assert.doesNotMatch(statements[3], /WHERE id IN/);
  assert.doesNotMatch(statements[3], /status =/);
  assert.deepEqual(postgresStatements(cart, 500), statements);
});

test('the reserved order schema is quoted', () => {
  const order = STORES.find((store) => store.id === 'order');
  assert.match(postgresStatements(order)[0], /ON "order"\."outbox"/);
});

test('mongo script is bounded and published-only', () => {
  const cms = STORES.find((store) => store.id === 'cms');
  const script = mongoScript(cms, 250);
  assert.match(script, /partialFilterExpression: \{ status: 'published' \}/);
  assert.match(script, /status: 'published', published_at: \{ \$lt: cutoff \}/);
  assert.match(script, /limit\(250\)/);
});

test('CLI parsing fails loudly on unknown flags', () => {
  assert.deepEqual(parseArgs(['--dry-run']).stores, []);
  assert.deepEqual(parseArgs(['--store', 'cms', '--store', 'auth']).stores, ['cms', 'auth']);
  assert.throws(() => parseArgs(['--nope']), /unknown argument/);
  assert.throws(() => parseArgs(['--batch', '0']), /positive integer/);
});

test('psql delete count is parsed strictly', () => {
  assert.equal(deletedFromPsql('DELETE 3'), 3);
  assert.throws(() => deletedFromPsql('ERROR: relation missing'), /unexpected psql/);
});

test('crontab schedules exactly one line per store', () => {
  const lines = read('retention/crontab').split(/\r?\n/)
    .filter((line) => line.trim() && !line.trim().startsWith('#'));
  const ids = lines.map((line) => line.match(/--store\s+(\S+)/)?.[1]);
  assert.deepEqual(ids.sort(), STORES.map((store) => store.id).sort());
});
