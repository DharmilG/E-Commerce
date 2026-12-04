/** Local, stack-free tests for the inf-009 relay metric and alert model. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RELAY_SERIES, ALL_OUTBOX_STORES, emptyRelayState, forceFailedPublish,
  observeRelay, evaluateAlerts, relaySamples, renderRelay,
} from './relay.mjs';
import { checkAlarms, checkRelayCoverage } from '../check-observability.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));
const rules = json('observability/relay-alerts.json').rules.filter((rule) => rule.field);

test('all six producer stores start at zero, including Mongo', () => {
  const state = emptyRelayState();
  assert.deepEqual(Object.keys(state), ALL_OUTBOX_STORES);
  assert.ok(Object.values(state).every((s) => s.failedRows === 0 && s.lockHeld === false));
});

test('a forced failed publish increments the failed-row metric', () => {
  const before = emptyRelayState();
  const after = forceFailedPublish(before, 'cart');
  assert.equal(before.cart.failedRows, 0, 'the model is immutable');
  assert.equal(after.cart.failedRows, 1);
  assert.equal(after.cart.forcedFailures, 1);
  assert.equal(after.auth.failedRows, 0, 'other producers are unaffected');
  assert.throws(() => forceFailedPublish(after, 'nope'), /unknown store/);
});

test('the failed-row alert fires only after its for-window', () => {
  const state = forceFailedPublish(emptyRelayState(), 'cart');
  assert.deepEqual(evaluateAlerts(state, rules, 0), {});
  assert.deepEqual(evaluateAlerts(state, rules, 299), {});
  assert.deepEqual(evaluateAlerts(state, rules, 300), { 'outbox-failed-rows': ['cart'] });
});

test('a held lease fires its own rule after the window', () => {
  const state = observeRelay(emptyRelayState(), 'cms', { lockHeld: true, leaseSeconds: 42 });
  const active = evaluateAlerts(state, rules, 300);
  assert.deepEqual(active['outbox-relay-lock-held'], ['cms']);
  assert.equal(active['outbox-failed-rows'], undefined);
});

test('relay samples use the declared series only', () => {
  const samples = relaySamples(forceFailedPublish(emptyRelayState(), 'order'));
  const text = renderRelay(samples);
  assert.match(text, /# TYPE ecom_outbox_failed_rows gauge/);
  assert.match(text, /ecom_outbox_failed_rows\{store="order"\} 1/);
  assert.match(text, /ecom_outbox_relay_lock_held\{store="cms"\} 0/);
  assert.equal(Object.keys(RELAY_SERIES).length, 3);
});

test('every alert resolves to an emitted metric and a runbook anchor', () => {
  assert.deepEqual(checkAlarms(json('observability/relay-alerts.json'), read('observability/RUNBOOK.md')), []);
});

test('the shared dashboard covers every consumer group and task queue', () => {
  const dashboard = json('observability/dashboards/relay.json');
  assert.deepEqual(checkRelayCoverage(dashboard, json('observability/topics.json')), []);
});
