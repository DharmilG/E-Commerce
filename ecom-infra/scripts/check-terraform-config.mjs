#!/usr/bin/env node
/**
 * Static gate for inf-010. Terraform is not installed in this environment and
 * no credentials or apply are involved, so this proves the written config is
 * complete and self-consistent — it does NOT prove a plan reads remote state.
 *
 *   node scripts/check-terraform-config.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const has = (text, needle) => text.includes(needle);

export function checkBackend(versions, backend) {
  const errors = [];
  if (!has(versions, 'backend "s3" {')) errors.push('main stack has no s3 backend');
  if (has(versions, 'backend "local" {')) errors.push('local backend was not removed');
  if (!/encrypt\s*=\s*true/.test(versions + backend)) errors.push('state encryption is not enabled');
  if (!/dynamodb_table\s*=/.test(backend)) errors.push('backend.hcl has no dynamodb_table');
  for (const key of ['bucket', 'key', 'region', 'dynamodb_table', 'encrypt']) {
    if (!new RegExp(`^${key}\\s*=`, 'm').test(backend)) errors.push(`backend.hcl is missing ${key}`);
  }
  if (/access_key|secret_key|session_token/.test(backend)) errors.push('backend.hcl contains credentials');
  if (!/required_version\s*=\s*">=\s*1\.9"/.test(versions)) errors.push('main stack needs terraform >= 1.9');
  return errors;
}

export function checkBootstrap(files) {
  const errors = [];
  const [versions, main, variables, outputs] = files;
  if (!/required_version\s*=\s*">=\s*1\.9"/.test(versions)) errors.push('bootstrap needs terraform >= 1.9');
  if (has(versions, 'backend "s3"')) errors.push('bootstrap illegally uses the backend it creates');
  if (!has(main, 'resource "aws_s3_bucket" "state"')) errors.push('bootstrap has no state bucket');
  if (!has(main, 'versioning_configuration') || !/status\s*=\s*"Enabled"/.test(main)) errors.push('bucket versioning is not enabled');
  if (!has(main, 'resource "aws_s3_bucket_server_side_encryption_configuration"')) errors.push('bucket encryption is missing');
  if (!has(main, 'resource "aws_s3_bucket_public_access_block"')) errors.push('public access block is missing');
  for (const flag of ['block_public_acls', 'block_public_policy', 'ignore_public_acls', 'restrict_public_buckets']) {
    if (!new RegExp(`${flag}\\s*=\\s*true`).test(main)) errors.push(`${flag} is not true`);
  }
  if (!has(main, 'resource "aws_dynamodb_table" "locks"')) errors.push('no DynamoDB lock table');
  if (!/hash_key\s*=\s*"LockID"/.test(main)) errors.push('lock table has no LockID hash key');
  if (!/name\s*=\s*"LockID"/.test(main) || !/type\s*=\s*"S"/.test(main)) errors.push('LockID attribute is not a string');
  if (!/billing_mode\s*=\s*"PAY_PER_REQUEST"/.test(main)) errors.push('lock table is not on-demand');
  if (!has(variables, 'variable "state_bucket"') || !has(variables, 'variable "lock_table"')) errors.push('bootstrap variables are missing');
  if (!has(outputs, 'output "state_bucket"') || !has(outputs, 'output "lock_table"')) errors.push('bootstrap outputs are missing');
  return errors;
}

export function checkMigration(doc) {
  const errors = [];
  for (const needle of [
    '-migrate-state',
    'terraform plan',
    '-backend-config=backend.hcl',
    '-backend=false',
    'answer **yes**',
  ]) {
    if (!has(doc, needle)) errors.push(`migration doc omits ${needle}`);
  }
  if (!/wrong state was copied/.test(doc)) errors.push('migration doc has no wrong-state recovery step');
  return errors;
}

/** The resources whose state must survive the migration are still declared. */
export function checkQueuesSurvive(sqs, iam) {
  const errors = [];
  for (const queue of ['notify-send-email', 'import-process-row', 'media-resize-image']) {
    if (!has(sqs, `"${queue}"`)) errors.push(`sqs.tf lost ${queue}`);
    if (!has(iam, 'resource "aws_iam_role" "task"')) errors.push('iam.tf lost the task roles');
  }
  return errors;
}

function main() {
  const errors = [
    ...checkBackend(read('aws/versions.tf'), read('aws/backend.hcl')),
    ...checkBootstrap([
      read('aws/bootstrap/versions.tf'),
      read('aws/bootstrap/main.tf'),
      read('aws/bootstrap/variables.tf'),
      read('aws/bootstrap/outputs.tf'),
    ]),
    ...checkMigration(read('aws/STATE-MIGRATION.md')),
    ...checkQueuesSurvive(read('aws/sqs.tf'), read('aws/iam.tf')),
  ];
  for (const error of errors) console.log(`FAIL  ${error}`);
  console.log(errors.length === 0
    ? 'terraform config static gate passed (no init/plan/apply performed)'
    : `\nterraform config static gate: ${errors.length} failure(s)`);
  if (errors.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
