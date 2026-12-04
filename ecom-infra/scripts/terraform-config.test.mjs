/** Local, stack-free tests for the inf-010 backend config. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  checkBackend, checkBootstrap, checkMigration, checkQueuesSurvive,
} from './check-terraform-config.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('written backend config passes the static gate', () => {
  assert.deepEqual(checkBackend(read('aws/versions.tf'), read('aws/backend.hcl')), []);
});

test('a local backend or committed credential is rejected', () => {
  const versions = read('aws/versions.tf');
  const backend = read('aws/backend.hcl');
  assert.ok(checkBackend(versions + '\nbackend "local" {}\n', backend).some((e) => e.includes('local backend')));
  assert.ok(checkBackend(versions, `${backend}\nsecret_key = "oops"`).some((e) => e.includes('credentials')));
});

test('bootstrap creates a versioned, encrypted, locked backend', () => {
  assert.deepEqual(checkBootstrap([
    read('aws/bootstrap/versions.tf'),
    read('aws/bootstrap/main.tf'),
    read('aws/bootstrap/variables.tf'),
    read('aws/bootstrap/outputs.tf'),
  ]), []);
});

test('bootstrap must not depend on the backend it creates', () => {
  const errors = checkBootstrap([
    `${read('aws/bootstrap/versions.tf')}\nbackend "s3" {}`,
    read('aws/bootstrap/main.tf'),
    read('aws/bootstrap/variables.tf'),
    read('aws/bootstrap/outputs.tf'),
  ]);
  assert.ok(errors.some((e) => e.includes('illegal')));
});

test('migration doc covers copy, verify and LocalStack isolation', () => {
  assert.deepEqual(checkMigration(read('aws/STATE-MIGRATION.md')), []);
});

test('queue declarations survive the backend change', () => {
  assert.deepEqual(checkQueuesSurvive(read('aws/sqs.tf'), read('aws/iam.tf')), []);
});
