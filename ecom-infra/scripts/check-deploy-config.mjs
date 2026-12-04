#!/usr/bin/env node
/**
 * Static gate for inf-004. No live stack is needed: it proves the config is
 * internally complete, not that the services are healthy (that is `pnpm smoke`).
 *
 *   node scripts/check-deploy-config.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const SERVICES = [
  'auth', 'catalog', 'cart', 'order', 'cms',
  'analytics', 'import', 'notify', 'search',
];
const IMAGE_KEYS = [
  'STOREFRONT_IMAGE', 'ADMIN_IMAGE', ...SERVICES.map((name) => `${name.toUpperCase()}_IMAGE`),
];
// Libraries ride with the services, but the pin sheet still records their exact
// versions so the cutover is one-line auditable. They are not image tags.
const LIBRARY_KEYS = ['CONTRACTS_VERSION', 'MESSAGING_VERSION'];
const CI_REPOS = [
  'storefront-ui', 'admin-app', ...SERVICES.map((name) => name === 'cms' ? 'cms-svc' : `${name}-svc`),
];

/** Exact repo keys, no floating tag, immutable suffix on every pin. */
export function validateVersions(text) {
  const errors = [];
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) { errors.push(`malformed line: ${trimmed}`); continue; }
    values[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }

  for (const key of IMAGE_KEYS) {
    if (!values[key]) { errors.push(`missing ${key}`); continue; }
    const value = values[key];
    if (/latest|:master|:main$/.test(value)) errors.push(`${key} is a floating tag: ${value}`);
    const tail = value.split(':').at(-1);
    // Admin is held to the same immutable format as every other image; the
    // reserved unscaffolded tag is no longer a valid pin.
    if (!/^0\.\d+\.\d+-[0-9a-f]{40}$/.test(tail)) errors.push(`${key} is not an immutable pin: ${value}`);
  }
  for (const key of LIBRARY_KEYS) {
    if (!values[key]) { errors.push(`missing ${key}`); continue; }
    // Exact release, never a range: the tarballs they describe are immutable.
    if (!/^\d+\.\d+\.\d+$/.test(values[key])) errors.push(`${key} is not an exact version: ${values[key]}`);
  }
  for (const key of Object.keys(values)) {
    if (!IMAGE_KEYS.includes(key) && !LIBRARY_KEYS.includes(key)) errors.push(`unexpected pin ${key}`);
  }
  const imagePins = IMAGE_KEYS.map((key) => values[key]).filter(Boolean);
  if (new Set(imagePins).size !== imagePins.length) errors.push('duplicate image pin');
  return errors;
}

/** Every prefix, health pair and upstream the smoke expects must be present. */
export function validateNginx(text) {
  const errors = [];
  for (const name of ['storefront', 'admin', ...SERVICES]) {
    if (!new RegExp(`upstream\\s+${name}\\b`).test(text)) errors.push(`missing upstream ${name}`);
  }
  for (const name of SERVICES) {
    for (const path of ['health', 'health/ready']) {
      const line = `location = /api/${name}/${path}`;
      if (!text.includes(line)) errors.push(`missing ${line}`);
    }
    if (!text.includes(`location /api/${name}/`)) errors.push(`missing prefix /api/${name}/`);
  }
  if (!text.includes('location /admin/')) errors.push('missing admin route');
  if (!/location\s*=\s*\/admin\s*\{[^}]*proxy_pass\s+http:\/\/admin\b/.test(text)) {
    errors.push('missing bare /admin proxy to admin upstream');
  }
  if (!/location\s+\/\s+\{/.test(text)) errors.push('missing storefront route');
  if (!text.includes('X-Request-Id')) errors.push('missing request id propagation');
  return errors;
}

/** The reusable gate must test before it pushes, and each repo must call it. */
export function validateCi(reusable, callers) {
  const errors = [];
  const testAt = reusable.indexOf('Test (blocks image push)');
  const pushAt = reusable.indexOf('Build and push immutable image');
  if (testAt < 0 || pushAt < 0 || testAt > pushAt) errors.push('test does not block the push');
  if (/^\s*continue-on-error\s*:/m.test(reusable)) errors.push('gate allows a step to continue on error');
  for (const repo of CI_REPOS) {
    const file = `${repo}.yml`;
    if (!callers.includes(file)) { errors.push(`missing CI caller ${file}`); continue; }
    const body = read(`ci/${file}`);
    if (!body.includes('uses: ./.github/workflows/reusable-build.yml')) errors.push(`${file} does not call the gate`);
    if (!body.includes('test-command:')) errors.push(`${file} has no blocking test command`);
  }
  return errors;
}

function main() {
  const errors = [
    ...validateVersions(read('VERSIONS.env')),
    ...validateNginx(read('nginx/nginx.conf')),
    ...validateCi(read('ci/reusable-build.yml'), readdirSync(new URL('../ci', import.meta.url))),
  ];
  for (const error of errors) console.log(`FAIL  ${error}`);
  console.log(errors.length === 0
    ? 'deploy config static gate passed'
    : `\ndeploy config static gate: ${errors.length} failure(s)`);
  if (errors.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
