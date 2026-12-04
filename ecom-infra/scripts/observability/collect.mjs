#!/usr/bin/env node
/**
 * inf-005 transport + outbox metric collector.
 *
 *   node scripts/observability/collect.mjs > metrics.prom
 *
 * Emits Prometheus exposition on stdout. Everything is read through the
 * containers' own clients (kafka shell scripts, psql, mongosh, boto3 inside
 * LocalStack), so the host needs no drivers, no AWS CLI and no credentials.
 * The pure parsers are covered by scripts/observability.test.mjs without a
 * running stack; the collection itself is runtime-dependent and UNVERIFIED
 * here.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const docker = (args, options = {}) =>
  execFileSync('docker', args, { encoding: 'utf8', ...options }).trim();
const psql = (sql) => docker(['exec', 'ecom-pg', 'psql', '-U', process.env.POSTGRES_USER ?? 'ecom', '-d', 'ecom', '-tAc', sql]);
const mongosh = (script) => docker(['exec', 'ecom-mongo', 'mongosh', '--quiet', '--eval', script]);
// The callers pass a shell command line; execFileSync cannot split it. Run it
// through the container's own shell so one argument is one program + flags.
const kafka = (script) => docker(['exec', 'ecom-kafka', '/bin/sh', '-c', script]);

/** Series this collector owns. Alarms and dashboards must reference only these. */
export const SERIES = {
  ecom_kafka_consumer_lag: { type: 'gauge', help: 'Log end offset minus committed offset.' },
  ecom_kafka_uncommitted: { type: 'gauge', help: '1 when the group has never committed this partition.' },
  ecom_kafka_dlq_depth: { type: 'gauge', help: 'End offsets summed across partitions of a .dlq topic.' },
  ecom_outbox_oldest_pending_age_seconds: { type: 'gauge', help: 'Age of the oldest pending outbox row per store.' },
  ecom_sqs_oldest_message_age_seconds: { type: 'gauge', help: 'ApproximateAgeOfOldestMessage per task queue.' },
  ecom_sqs_visible_messages: { type: 'gauge', help: 'ApproximateNumberOfMessagesVisible per task queue.' },
  ecom_sqs_dlq_depth: { type: 'gauge', help: 'Visible messages in a task queue DLQ.' },
};

/** Parse `kafka-consumer-groups.sh --describe --all-groups`. */
export function parseConsumerGroups(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return [];
  // The CLI prints "Consumer group ... has no active members." before the
  // first table, so the header is not necessarily the first line.
  const headerLine = lines.find((line) => /\bGROUP\b/.test(line) && /\bTOPIC\b/.test(line));
  if (!headerLine) return [];
  const header = headerLine.trim().split(/\s+/);
  const column = (name) => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`consumer-groups output has no ${name} column`);
    return index;
  };
  const group = column('GROUP');
  const topic = column('TOPIC');
  const partition = column('PARTITION');
  const current = column('CURRENT-OFFSET');
  const end = column('LOG-END-OFFSET');

  return lines.filter((line) => line !== headerLine).map((line) => {
    const cols = line.trim().split(/\s+/);
    const raw = cols[current];
    return {
      group: cols[group],
      topic: cols[topic],
      partition: Number(cols[partition]),
      // A '-' offset means "never committed", not "committed at zero". The
      // observability doc is explicit that those two states must be distinct.
      currentOffset: raw === '-' || raw === undefined ? null : Number(raw),
      logEndOffset: Number(cols[end]),
    };
  }).filter((row) =>
    Number.isInteger(row.partition) && Number.isFinite(row.logEndOffset));
}

/** Lag is undefined for a never-committed partition; emit the flag instead. */
export function lagFor(row) {
  return row.currentOffset === null ? null : row.logEndOffset - row.currentOffset;
}

/** Parse `kafka-get-offsets.sh`: `topic:partition:offset` per line. */
export function parseGetOffsets(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const match = /^(.+):(\d+):(\d+)$/.exec(line);
    if (!match) throw new Error(`unexpected get-offsets line: ${line}`);
    return { topic: match[1], partition: Number(match[2]), offset: Number(match[3]) };
  });
}

export function escapeLabel(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

/** One Prometheus sample line. */
export function toPrometheusLine(name, labels, value) {
  const labelText = Object.entries(labels)
    .map(([key, val]) => `${key}="${escapeLabel(val)}"`)
    .join(',');
  return `${name}{${labelText}} ${value}`;
}

function loadRegistry() {
  return JSON.parse(readFileSync(new URL('../../observability/topics.json', import.meta.url), 'utf8'));
}

function kafkaLagMetrics() {
  const rows = parseConsumerGroups(kafka('/opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --all-groups'));
  const samples = [];
  for (const row of rows) {
    const labels = { group: row.group, topic: row.topic, partition: row.partition };
    const lag = lagFor(row);
    if (lag === null) samples.push({ name: 'ecom_kafka_uncommitted', labels, value: 1 });
    else samples.push({ name: 'ecom_kafka_consumer_lag', labels, value: lag });
  }
  return samples;
}

function kafkaDlqMetrics() {
  const registry = loadRegistry();
  const samples = [];
  for (const { name } of registry.topics) {
    const topic = `${name}.dlq`;
    const rows = parseGetOffsets(kafka(`/opt/kafka/bin/kafka-get-offsets.sh --bootstrap-server localhost:9092 --topic ${topic}`));
    samples.push({
      name: 'ecom_kafka_dlq_depth',
      labels: { topic },
      value: rows.reduce((sum, row) => sum + row.offset, 0),
    });
  }
  return samples;
}

function outboxAgeMetrics() {
  const stores = ['auth', 'cart', 'catalog', 'order', 'import'];
  const samples = stores.map((store) => {
    const sql = `select coalesce(extract(epoch from (now() - min(created_at)))::bigint, 0) from "${store}".outbox where status = 'pending'`;
    return {
      name: 'ecom_outbox_oldest_pending_age_seconds',
      labels: { store },
      value: Number(psql(sql)),
    };
  });

  // Mongo has no SQL: the oldest pending cms_outbox document is read with a
  // one-group aggregate and the age is computed from its stored Date.
  const script = `
    const rows = db.getSiblingDB('ecom_cms').cms_outbox
      .aggregate([{ $match: { status: 'pending' } }, { $group: { _id: null, oldest: { $min: '$created_at' } } }]).toArray();
    print(rows.length && rows[0].oldest ? Math.floor((Date.now() - rows[0].oldest.getTime()) / 1000) : 0);
  `;
  samples.push({
    name: 'ecom_outbox_oldest_pending_age_seconds',
    labels: { store: 'cms' },
    value: Number(mongosh(script)),
  });
  return samples;
}

function sqsMetrics() {
  const registry = loadRegistry();
  const names = [...registry.taskQueues, ...registry.taskQueues.map((name) => `${name}-dlq`)];
  const program = `
import json, os, boto3
sqs = boto3.client("sqs", endpoint_url="http://localhost:4566",
                   region_name=os.environ.get("AWS_DEFAULT_REGION", "us-east-1"),
                   aws_access_key_id="test", aws_secret_access_key="test")
out = {}
for name in ${JSON.stringify(names)}:
    url = sqs.get_queue_url(QueueName=name)["QueueUrl"]
    attrs = sqs.get_queue_attributes(QueueUrl=url, AttributeNames=["All"])["Attributes"]
    out[name] = {
        "age": int(attrs.get("ApproximateAgeOfOldestMessage", 0)),
        "visible": int(attrs.get("ApproximateNumberOfMessagesVisible", 0)),
    }
print(json.dumps(out))
`;
  const out = JSON.parse(docker(['exec', '-i', 'ecom-localstack', 'python3', '-'], { input: program }));
  const samples = [];
  for (const queue of registry.taskQueues) {
    samples.push({ name: 'ecom_sqs_oldest_message_age_seconds', labels: { queue }, value: out[queue]?.age ?? 0 });
    samples.push({ name: 'ecom_sqs_visible_messages', labels: { queue }, value: out[queue]?.visible ?? 0 });
    samples.push({ name: 'ecom_sqs_dlq_depth', labels: { queue }, value: out[`${queue}-dlq`]?.visible ?? 0 });
  }
  return samples;
}

export function collect() {
  return [
    ...kafkaLagMetrics(),
    ...kafkaDlqMetrics(),
    ...outboxAgeMetrics(),
    ...sqsMetrics(),
  ];
}

export function render(samples) {
  const lines = [];
  for (const [name, meta] of Object.entries(SERIES)) {
    lines.push(`# HELP ${name} ${meta.help}`, `# TYPE ${name} ${meta.type}`);
  }
  for (const sample of samples) {
    if (!SERIES[sample.name]) throw new Error(`unknown series ${sample.name}`);
    lines.push(toPrometheusLine(sample.name, sample.labels, sample.value));
  }
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(render(collect()));
}

export { ROOT };
