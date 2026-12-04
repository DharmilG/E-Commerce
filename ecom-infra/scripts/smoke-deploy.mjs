#!/usr/bin/env node
/**
 * Post-deploy smoke for inf-004: /health and /health/ready for every service,
 * plus the edge, storefront and admin roots.
 *
 *   SMOKE_BASE_URL=http://localhost pnpm smoke
 *
 * The probe talks only to the public origin, never to a service directly: if a
 * prefix is missing from nginx, the smoke must catch it. Targets are derived
 * from VERSIONS.env, so a repo with no pin cannot silently be skipped.
 *
 * Runtime-dependent: this file needs a live stack. The exported helpers are
 * pure and are covered by smoke-deploy.test.mjs without one.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Parse the KEY=VALUE subset of a dotenv file. Comments and blanks are ignored. */
export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

/** IMAGE pin key -> the external path prefix nginx exposes. */
const PREFIXES = {
  STOREFRONT_IMAGE: '/',
  ADMIN_IMAGE: '/admin/',
  AUTH_IMAGE: '/api/auth/',
  CATALOG_IMAGE: '/api/catalog/',
  CART_IMAGE: '/api/cart/',
  ORDER_IMAGE: '/api/order/',
  CMS_IMAGE: '/api/cms/',
  ANALYTICS_IMAGE: '/api/analytics/',
  IMPORT_IMAGE: '/api/import/',
  NOTIFY_IMAGE: '/api/notify/',
  SEARCH_IMAGE: '/api/search/',
};

/** One probe target per pinned repo, plus the edge's own liveness. */
export function deployTargets(env) {
  const targets = [{ name: 'edge', prefix: '/health', paths: ['/health'] }];
  for (const [key, prefix] of Object.entries(PREFIXES)) {
    if (!env[key]) continue;
    const name = key.replace(/_IMAGE$/, '').toLowerCase();
    const paths = name === 'storefront' || name === 'admin'
      ? [prefix]
      : [`${prefix}health`, `${prefix}health/ready`];
    targets.push({ name, prefix, paths });
  }
  return targets;
}

/** Join a base origin and a target path without doubling slashes. */
export function probeUrl(baseUrl, path) {
  return `${baseUrl.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export function allPassed(results) {
  return results.length > 0 && results.every((result) => result.ok);
}

async function probe(baseUrl, target, path) {
  const url = probeUrl(baseUrl, path);
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { 'x-request-id': `smoke-${Date.now()}` },
    });
    const body = (await response.text()).slice(0, 200).replace(/\s+/g, ' ');
    const ok = response.status === 200;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${target.name} ${path} — ${response.status} ${body}`);
    return { name: target.name, path, ok, status: response.status };
  } catch (error) {
    console.log(`FAIL  ${target.name} ${path} — ${error.message}`);
    return { name: target.name, path, ok: false, status: 0 };
  }
}

async function main() {
  const env = parseEnv(readFileSync(new URL('../VERSIONS.env', import.meta.url), 'utf8'));
  const baseUrl = process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:80';
  const targets = deployTargets(env);
  const results = [];

  for (const target of targets) {
    for (const path of target.paths) results.push(await probe(baseUrl, target, path));
  }

  const passed = results.filter((result) => result.ok).length;
  console.log(`\n${passed}/${results.length} smoke checks passed against ${baseUrl}`);
  if (!allPassed(results)) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}

export { ROOT };
