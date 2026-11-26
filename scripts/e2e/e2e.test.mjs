import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { missingDependencies, offsetDepth, record, sleep, strictExitCode } from './support.mjs';

describe('tst-001 harness helpers', () => {
  it('treats a missing or unhealthy dependency as missing', () => {
    const rows = [
      { Service: 'postgres', State: 'running', Health: 'healthy' },
      { Service: 'redis', State: 'running' },
      { Service: 'mongo', State: 'running', Health: 'starting' },
      { Service: 'kafka', State: 'running', Health: 'healthy' },
      { Service: 'localstack', State: 'running', Health: 'healthy' },
      { Service: 'mailpit', State: 'running', Health: 'healthy' },
    ];
    assert.deepEqual(missingDependencies(rows), ['mongo']);
    assert.equal(missingDependencies([]).length, 6);
  });

  it('sums Kafka partition end offsets without losing multi-partition topics', () => {
    assert.equal(offsetDepth('order.created.dlq:0:3\norder.created.dlq:1:0\norder.created.dlq:2:7\n'), 10);
    assert.equal(offsetDepth(''), 0);
  });

  it('records one status per named assertion', () => {
    const results = [];
    record(results, 'PASS', 'service: auth', ':4010/health', { silent: true });
    record(results, 'SKIP', 'compose dependencies healthy', 'stack down', { silent: true });
    assert.deepEqual(results.map((r) => r.status), ['PASS', 'SKIP']);
    assert.equal(results[0].detail, ':4010/health');
  });

  it('sleep resolves', async () => {
    await sleep(1);
  });

  it('default mode tolerates a skip, require-live does not', () => {
    const skipped = [{ name: 'compose dependencies healthy', status: 'SKIP' }];
    const expected = ['compose dependencies healthy', 'service: auth'];
    assert.equal(strictExitCode(skipped, { expected }), 0);
    assert.equal(strictExitCode(skipped, { requireLive: true, expected }), 1);
  });

  it('missing assertions fail require-live even without an explicit SKIP', () => {
    const passed = [{ name: 'compose dependencies healthy', status: 'PASS' }];
    assert.equal(strictExitCode(passed, { expected: ['compose dependencies healthy', 'service: auth'] }), 0);
    assert.equal(strictExitCode(passed, { requireLive: true, expected: ['compose dependencies healthy', 'service: auth'] }), 1);
  });

  it('a FAIL is non-zero in both modes', () => {
    const failed = [{ name: 'dlq', status: 'FAIL' }];
    assert.equal(strictExitCode(failed), 1);
    assert.equal(strictExitCode(failed, { requireLive: true }), 1);
  });
});
