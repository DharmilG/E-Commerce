/**
 * Retention policy for inf-008. The windows are the source topic retention
 * from the contracts messaging catalog (3d / 7d / 30d): a row is only pruned
 * once no consumer can receive a redelivery of that event any more.
 *
 * One entry per store. A store gets exactly one scheduled sweep, which handles
 * every table it owns. Adding a table means adding it here, not a new script.
 *
 * `retentionDays` is deliberately >= the longest topic retention that can
 * produce the table. A longer window is safe; a shorter one would delete rows
 * a redelivery could still need. validateStores() enforces that invariant.
 */
export const TOPIC_RETENTION_DAYS = Object.freeze({
  'user.registered': 7,
  'cart.updated': 7,
  'cart.abandoned': 7,
  'order.created': 30,
  'order.status.updated': 30,
  'product.imported': 7,
  'product.updated': 7,
  'category.updated': 7,
  'cms.updated': 7,
  'blog.updated': 7,
  'page.viewed': 3,
});

/** Every topic a consumer of this table can redeliver. */
const OUTBOX_TOPICS = {
  auth: ['user.registered'],
  cart: ['cart.updated'],
  catalog: ['product.updated', 'category.updated'],
  order: ['order.created', 'order.status.updated'],
  import: ['product.imported'],
};
const PROCESSED_TOPICS = {
  cart: ['order.created'],
  catalog: ['order.created', 'product.imported'],
  search: ['product.updated', 'category.updated', 'product.imported', 'blog.updated'],
  notify: ['user.registered', 'cart.abandoned', 'order.created', 'order.status.updated'],
};

const outbox = (topics, retentionDays) => ({
  table: 'outbox', column: 'published_at', indexName: 'idx_outbox_published',
  topics, retentionDays, terminalOnly: true,
});
const processed = (indexName, topics, retentionDays) => ({
  table: 'processed_events', column: 'processed_at', indexName,
  topics, retentionDays, terminalOnly: false,
});
const postgres = (id, schema, tables) => ({ id, kind: 'postgres', schema, tables });

export const STORES = Object.freeze([
  postgres('auth', 'auth', [outbox(OUTBOX_TOPICS.auth, 7)]),
  postgres('cart', 'cart', [
    outbox(OUTBOX_TOPICS.cart, 7),
    processed('idx_cart_processed_events_processed_at', PROCESSED_TOPICS.cart, 30),
  ]),
  postgres('catalog', 'catalog', [
    outbox(OUTBOX_TOPICS.catalog, 7),
    processed('idx_catalog_processed_events_processed_at', PROCESSED_TOPICS.catalog, 30),
  ]),
  // `"order"` is a reserved word; the store quotes identifiers, so we do too.
  postgres('order', 'order', [outbox(OUTBOX_TOPICS.order, 30)]),
  postgres('import', 'import', [outbox(OUTBOX_TOPICS.import, 7)]),
  postgres('search', 'search', [
    processed('idx_processed_events_processed_at', PROCESSED_TOPICS.search, 7),
  ]),
  postgres('notify', 'notify', [
    processed('idx_notify_processed_events_processed_at', PROCESSED_TOPICS.notify, 30),
  ]),
  {
    id: 'cms',
    kind: 'mongo',
    database: 'ecom_cms',
    collection: 'cms_outbox',
    tables: [{ table: 'cms_outbox', column: 'published_at', indexName: 'idx_outbox_published', topics: ['cms.updated', 'blog.updated'], retentionDays: 7, terminalOnly: true }],
  },
]);

/** A row is prunable only when its terminal timestamp is strictly older than the cutoff. */
export function isPrunable(row, cutoffMs) {
  if (!row) return false;
  if (row.status !== undefined && row.status !== 'published') return false;
  const timestamp = row.published_at ?? row.processed_at;
  return timestamp !== null && timestamp !== undefined && Date.parse(timestamp) < cutoffMs;
}

/** Cutoff in epoch ms. Pure so the boundary can be tested without a clock. */
export function cutoffMs(retentionDays, nowMs) {
  return nowMs - retentionDays * 24 * 60 * 60 * 1000;
}

/** Fail fast if a table would prune inside a live redelivery window. */
export function validateStores(stores = STORES) {
  const errors = [];
  const ids = new Set();
  for (const store of stores) {
    if (ids.has(store.id)) errors.push(`duplicate store ${store.id}`);
    ids.add(store.id);
    if (!['postgres', 'mongo'].includes(store.kind)) errors.push(`${store.id} has unknown kind ${store.kind}`);
    if (!store.tables?.length) errors.push(`${store.id} has no tables`);
    for (const table of store.tables ?? []) {
      const needed = Math.max(...table.topics.map((topic) => TOPIC_RETENTION_DAYS[topic] ?? Infinity));
      if (table.retentionDays < needed) {
        errors.push(`${store.id}.${table.table}: ${table.retentionDays}d is shorter than topic retention ${needed}d`);
      }
      if (!['published_at', 'processed_at'].includes(table.column)) {
        errors.push(`${store.id}.${table.table}: unsupported column ${table.column}`);
      }
    }
  }
  return errors;
}

const quote = (identifier) => `"${identifier}"`;

/**
 * Bounded delete: the subquery uses the timestamp index, LIMIT caps the time
 * any one transaction holds a lock, and `status = 'published'` means pending
 * and failed rows (undelivered events) are never candidates. A second run
 * finds nothing — the sweep is idempotent.
 *
 * Service DDL has no published_at index, and notify.processed_events has no
 * processed_at index. Creating the missing ones here is idempotent and avoids
 * editing repos this task does not own; without them the prune is a sequential
 * scan of the largest table in the store. The other index names match the DDL
 * exactly, so IF NOT EXISTS is a no-op there.
 */
export function postgresStatements(store, batchSize = 1000) {
  const statements = [];
  for (const table of store.tables) {
    const relation = `${quote(store.schema)}.${quote(table.table)}`;
    const indexWhere = table.terminalOnly ? ` WHERE status = 'published'` : '';
    // Outbox rows have a surrogate `id`; processed_events is keyed by event_id.
    const key = table.table === 'processed_events' ? 'event_id' : 'id';
    statements.push(
      `CREATE INDEX IF NOT EXISTS ${table.indexName} ON ${relation} (${table.column})${indexWhere};`,
    );
    statements.push(
      `DELETE FROM ${relation} WHERE ${key} IN (` +
      `SELECT ${key} FROM ${relation} WHERE ${table.column} < (now() - interval '${table.retentionDays} days')` +
      (table.terminalOnly ? ` AND status = 'published'` : '') +
      ` ORDER BY ${table.column} LIMIT ${batchSize}` +
      `);`,
    );
  }
  return statements;
}

/** Mongo equivalent: same bounded, index-backed, published-only rule. */
export function mongoScript(store, batchSize = 1000) {
  const table = store.tables[0];
  const days = table.retentionDays * 24 * 60 * 60 * 1000;
  return `
const coll = db.getSiblingDB(${JSON.stringify(store.database)}).${store.collection};
coll.createIndex({ published_at: 1 }, { name: 'idx_outbox_published', partialFilterExpression: { status: 'published' }, background: true });
const cutoff = new Date(Date.now() - ${days});
const ids = coll.find({ status: 'published', published_at: { $lt: cutoff } }, { _id: 1 }).limit(${batchSize}).toArray().map((d) => d._id);
const result = ids.length ? coll.deleteMany({ _id: { $in: ids } }) : { deletedCount: 0 };
print(JSON.stringify({ deletedCount: result.deletedCount }));
`;
}
