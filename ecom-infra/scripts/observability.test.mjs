/** Local, stack-free tests for the inf-005 collector parsers and wiring. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseConsumerGroups, lagFor, parseGetOffsets, escapeLabel,
  toPrometheusLine, render, SERIES,
} from './observability/collect.mjs';
import {
  checkAlarms, checkDashboards, checkTopics, checkSourceEmits, runbookAnchors,
} from './check-observability.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));

const GROUPS = `GROUP        TOPIC            PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG  CONSUMER-ID  HOST  CLIENT-ID
notify-svc  order.created    0          100             110             10   -            /1.2   c
cart-svc    order.created    1          -               42              -    -            /1.2   c
cart-svc    order.created    2          9               9               0    -            /1.2   c
`;

test('consumer groups parse by header name, not by column position', () => {
  const rows = parseConsumerGroups(GROUPS);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], {
    group: 'notify-svc', topic: 'order.created', partition: 0,
    currentOffset: 100, logEndOffset: 110,
  });
});

test('repeated CLI headers and empty-group notices are not exported as samples', () => {
  const noisy = `Consumer group 'analytics-svc' has no active members.\n${GROUPS}\nGROUP TOPIC PARTITION CURRENT-OFFSET LOG-END-OFFSET LAG CONSUMER-ID HOST CLIENT-ID\ncart-svc order.created 0 3 3 0 - - -\n`;
  const rows = parseConsumerGroups(noisy);
  assert.equal(rows.length, 4);
  assert.ok(rows.every((row) => Number.isInteger(row.partition) && Number.isFinite(row.logEndOffset)));
});

test('never-committed is distinct from zero lag', () => {
  const rows = parseConsumerGroups(GROUPS);
  assert.equal(lagFor(rows[0]), 10);
  assert.equal(lagFor(rows[1]), null);
  assert.equal(lagFor(rows[2]), 0);
});

test('get-offsets sums into DLQ depth', () => {
  const rows = parseGetOffsets('order.created.dlq:0:4\norder.created.dlq:1:7\n');
  assert.equal(rows.reduce((sum, row) => sum + row.offset, 0), 11);
  assert.throws(() => parseGetOffsets('garbage'), /unexpected get-offsets/);
});

test('prometheus labels escape backslash, quote and newline', () => {
  assert.equal(escapeLabel('a"b\\c\nd'), 'a\\"b\\\\c\\nd');
  assert.equal(
    toPrometheusLine('m', { topic: 'a"b' }, 3),
    'm{topic="a\\"b"} 3',
  );
});

test('render rejects a sample outside the declared series set', () => {
  assert.match(render([{ name: 'ecom_kafka_dlq_depth', labels: { topic: 'x.dlq' }, value: 0 }]), /# TYPE ecom_kafka_dlq_depth gauge/);
  assert.throws(() => render([{ name: 'made_up', labels: {}, value: 1 }]), /unknown series/);
});

test('markdown headings become GitHub anchors', () => {
  const anchors = runbookAnchors('## Stuck outbox\n### DLQ replay\n');
  assert.deepEqual([...anchors], ['stuck-outbox', 'dlq-replay']);
});

test('every alarm and dashboard panel resolves to an emitted series', () => {
  const runbook = read('observability/RUNBOOK.md');
  const source = read('scripts/observability/collect.mjs');
  assert.deepEqual(checkAlarms(json('observability/alarms.json'), runbook), []);
  const files = ['kafka.json', 'sqs.json', 'outbox.json', 'relay.json'];
  assert.deepEqual(checkDashboards(files, json), []);
  assert.deepEqual(checkSourceEmits({ collect: source, relay: read('scripts/observability/relay.mjs') }), []);
  assert.deepEqual(checkTopics(json('observability/topics.json')), []);
  assert.ok(Object.keys(SERIES).length >= 7);
});

test('an alarm naming an unknown metric is rejected', () => {
  const errors = checkAlarms({ rules: [{ id: 'x', metric: 'nope', condition: '> 0', severity: 'BACKLOG', runbook: 'RUNBOOK.md#consumer-lag' }] }, '## Consumer lag');
  assert.ok(errors.some((error) => error.includes('unknown metric')));
});
