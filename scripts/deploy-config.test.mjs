/** Local, stack-free tests for the inf-004 config and smoke helpers. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv, deployTargets, probeUrl, allPassed } from './smoke-deploy.mjs';
import { validateVersions, validateNginx } from './check-deploy-config.mjs';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('dotenv parser ignores comments and blanks', () => {
  assert.deepEqual(parseEnv('# note\n\nA=1\nB = two = signs \n'), { A: '1', B: 'two = signs' });
});

test('one target per pin, two health paths per service', () => {
  const env = parseEnv('STOREFRONT_IMAGE=x\nADMIN_IMAGE=y\nAUTH_IMAGE=z\n');
  const targets = deployTargets(env);
  assert.deepEqual(targets.map((t) => t.name), ['edge', 'storefront', 'admin', 'auth']);
  assert.deepEqual(targets.at(-1).paths, ['/api/auth/health', '/api/auth/health/ready']);
  assert.deepEqual(targets[2].paths, ['/admin/']);
});

test('probe url joins without doubling slashes', () => {
  assert.equal(probeUrl('http://x:80/', '/health'), 'http://x:80/health');
  assert.equal(probeUrl('http://x:80', 'api/cart/health'), 'http://x:80/api/cart/health');
});

test('empty result set is a failure, not a vacuous pass', () => {
  assert.equal(allPassed([]), false);
  assert.equal(allPassed([{ ok: true }, { ok: true }]), true);
  assert.equal(allPassed([{ ok: true }, { ok: false }]), false);
});

test('version validator rejects floating and non-hex pins', () => {
  const good = read('VERSIONS.env');
  assert.deepEqual(validateVersions(good), []);
  const sha = 'a'.repeat(40);
  const bad = `AUTH_IMAGE=ghcr.io/e-commerce-bda/auth-svc:latest\nSTOREFRONT_IMAGE=ghcr.io/e-commerce-bda/storefront-ui:0.1.0-${sha}\n`;
  const errors = validateVersions(bad);
  assert.ok(errors.some((e) => e.includes('floating')));
  assert.ok(errors.some((e) => e.includes('missing')));
});

test('admin pin is held to the same immutable format as the services', () => {
  const good = read('VERSIONS.env');
  assert.deepEqual(validateVersions(good), []);
  const reserved = good.replace(
    /ADMIN_IMAGE=.*/,
    'ADMIN_IMAGE=ghcr.io/e-commerce-bda/admin-app:0.0.0-unscaffolded',
  );
  assert.ok(validateVersions(reserved).some((e) => e.includes('ADMIN_IMAGE is not an immutable pin')));
  const floating = good.replace(/ADMIN_IMAGE=.*/, 'ADMIN_IMAGE=ghcr.io/e-commerce-bda/admin-app:latest');
  assert.ok(validateVersions(floating).some((e) => e.includes('floating')));
});

test('version validator requires exact library versions', () => {
  const good = read('VERSIONS.env');
  assert.deepEqual(validateVersions(good), []);
  // Version-agnostic: the pin changes with contracts releases; only the
  // missing-key behaviour is under test here.
  const dropped = good.replace(/^CONTRACTS_VERSION=.*$/m, '');
  assert.ok(validateVersions(dropped).some((e) => e.includes('missing CONTRACTS_VERSION')));
  const ranged = good.replace('MESSAGING_VERSION=0.6.0', 'MESSAGING_VERSION=^0.6.0');
  assert.ok(validateVersions(ranged).some((e) => e.includes('MESSAGING_VERSION')));
});

test('nginx validator catches a dropped service prefix', () => {
  assert.deepEqual(validateNginx(read('nginx/nginx.conf')), []);
  const broken = read('nginx/nginx.conf').replace('location = /api/search/health/ready', 'location = /api/search/gone');
  assert.ok(validateNginx(broken).some((e) => e.includes('/api/search/health/ready')));
});

test('nginx validator requires the bare /admin route to proxy to admin', () => {
  const good = read('nginx/nginx.conf');
  assert.deepEqual(validateNginx(good), []);
  const redirected = good.replace(
    /location = \/admin\s*\{ proxy_pass http:\/\/admin\/; \}/,
    'location = /admin { return 301 /admin/; }',
  );
  assert.ok(validateNginx(redirected).some((e) => e.includes('bare /admin')));
});
