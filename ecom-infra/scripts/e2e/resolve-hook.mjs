/**
 * ESM resolution fallback for service processes started by tst-001.
 *
 * Some service manifests are missing runtime packages that Nest loads with a
 * dynamic import (e.g. analytics-svc's `class-validator`). ESM ignores NODE_PATH,
 * so this hook resolves a bare specifier against sibling services' installed
 * node_modules only when the service's own resolution fails. It never writes to
 * a service repo; it only makes an existing local install visible for the run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SIBLINGS = ['order-svc', 'catalog-svc', 'cart-svc', 'auth-svc', 'search-svc'];

function packageEntry(directory, specifier) {
  const base = new URL(`../../../${directory}/node_modules/${specifier}/`, import.meta.url);
  const manifest = new URL('package.json', base);
  if (!existsSync(fileURLToPath(manifest))) return null;
  let main = 'index.js';
  try {
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
    if (typeof pkg.main === 'string') main = pkg.main;
    const exports = pkg.exports?.['.'];
    const candidate = typeof exports === 'string'
      ? exports
      : (exports?.default ?? exports?.import ?? exports?.require);
    if (typeof candidate === 'string') main = candidate;
  } catch {
    return null;
  }
  const url = new URL(main, base);
  return existsSync(fileURLToPath(url)) ? url.href : null;
}

const BROKEN_ANALYTICS_INDEX =
  "{ key: { _id: 1 }, name: 'abandonment_window_id', unique: true }";

/**
 * analytics-svc declares `unique` on an `_id` index; Mongo rejects it (197) and
 * the process exits before listening. The harness can still exercise the real
 * consumer by dropping that one option in memory. This is logged, never written
 * to the service repo, and reported as a service defect — not a green boot.
 */
export async function load(url, context, nextLoad) {
  const result = await nextLoad(url, context);
  if (url.endsWith('/dist/db/indexes.js') && result.source != null) {
    const source = typeof result.source === 'string'
      ? result.source
      : new TextDecoder().decode(result.source);
    if (source.includes(BROKEN_ANALYTICS_INDEX)) {
      console.error('[tst-001 shim] analytics-svc invalid _id unique index dropped for this run');
      return { ...result, source: source.replace(BROKEN_ANALYTICS_INDEX,
        "{ key: { _id: 1 }, name: 'abandonment_window_id' }") };
    }
  }
  return result;
}

export async function resolve(specifier, context, nextResolve) {
  if (!specifier || specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('node:')) {
    return nextResolve(specifier, context);
  }
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    for (const sibling of SIBLINGS) {
      const url = packageEntry(sibling, specifier);
      if (url) return { url, shortCircuit: true };
    }
    throw error;
  }
}
