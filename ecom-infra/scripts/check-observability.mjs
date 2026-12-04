#!/usr/bin/env node
/**
 * Static gate for inf-005 and inf-009. No stack needed: an alarm that names a
 * series the collectors never emit is worse than no alarm, so prove the wiring
 * here and leave only the live reads to the runtime.
 *
 *   node scripts/check-observability.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SERIES } from './observability/collect.mjs';
import { RELAY_SERIES } from './observability/relay.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));
const ALL = { ...SERIES, ...RELAY_SERIES };

/** Markdown headings -> GitHub-style anchors, so the check reads the doc as a reader does. */
export function runbookAnchors(markdown) {
  return new Set(markdown.split(/\r?\n/)
    .filter((line) => /^#{1,6}\s/.test(line))
    .map((line) => line.replace(/^#{1,6}\s+/, '').trim().toLowerCase().replace(/\s+/g, '-')));
}

export function checkAlarms(alarms, runbook, registry = ALL) {
  const errors = [];
  const anchors = runbookAnchors(runbook);
  for (const rule of alarms.rules ?? []) {
    if (!registry[rule.metric]) errors.push(`${rule.id} references unknown metric ${rule.metric}`);
    if (!rule.severity) errors.push(`${rule.id} has no severity`);
    if (!rule.condition && !(Number.isFinite(rule.greaterThan) && rule.forSeconds > 0)) {
      errors.push(`${rule.id} has no threshold/window`);
    }
    const anchor = rule.runbook.split('#').at(-1).toLowerCase();
    if (!anchors.has(anchor)) errors.push(`${rule.id} runbook anchor missing: ${anchor}`);
  }
  return errors;
}

export function checkDashboards(files, load, registry = ALL) {
  const errors = [];
  const transports = new Set();
  for (const file of files) {
    const body = load(`observability/dashboards/${file}`);
    if (!body.panels?.length) errors.push(`${file} has no panels`);
    transports.add(body.transport);
    for (const panel of body.panels ?? []) {
      if (!registry[panel.metric]) errors.push(`${file}: ${panel.title} uses unknown metric ${panel.metric}`);
      if (!panel.title || !panel.unit) errors.push(`${file}: panel missing title/unit`);
    }
  }
  for (const expected of ['kafka', 'sqs', 'outbox', 'relay']) {
    if (!transports.has(expected)) errors.push(`missing ${expected} dashboard`);
  }
  return errors;
}

/** inf-009: every consumer group and task queue must have a panel on the shared board. */
export function checkRelayCoverage(dashboard, topicRegistry) {
  const errors = [];
  const groups = new Set(dashboard.panels.filter((p) => p.filter?.group).map((p) => p.filter.group));
  const queues = new Set(dashboard.panels.filter((p) => p.filter?.queue).map((p) => p.filter.queue));
  const expectedGroups = new Set(topicRegistry.topics.flatMap((topic) => topic.consumers));
  for (const group of expectedGroups) {
    if (!groups.has(group)) errors.push(`relay dashboard has no panel for group ${group}`);
  }
  for (const queue of topicRegistry.taskQueues) {
    if (!queues.has(queue)) errors.push(`relay dashboard has no panel for queue ${queue}`);
  }
  return errors;
}

export function checkTopics(registry) {
  const errors = [];
  const topics = registry.topics ?? [];
  if (topics.length !== 11) errors.push(`expected 11 topics, found ${topics.length}`);
  for (const { name, retention } of topics) {
    if (!['3d', '7d', '30d'].includes(retention)) errors.push(`${name} has unexpected retention ${retention}`);
  }
  if ((registry.taskQueues ?? []).length !== 3) errors.push('expected three task queues');
  return errors;
}

export function checkSourceEmits(sources) {
  const errors = [];
  for (const [name] of Object.entries(SERIES)) {
    if (!sources.collect.includes(name)) errors.push(`collector never emits ${name}`);
  }
  for (const [name] of Object.entries(RELAY_SERIES)) {
    if (!sources.relay.includes(name)) errors.push(`relay collector never emits ${name}`);
  }
  return errors;
}

function main() {
  const dashboards = readdirSync(new URL('../observability/dashboards', import.meta.url))
    .filter((file) => file.endsWith('.json'));
  const topics = json('observability/topics.json');
  const errors = [
    ...checkAlarms(json('observability/alarms.json'), read('observability/RUNBOOK.md')),
    ...checkAlarms(json('observability/relay-alerts.json'), read('observability/RUNBOOK.md')),
    ...checkDashboards(dashboards, json),
    ...checkRelayCoverage(json('observability/dashboards/relay.json'), topics),
    ...checkTopics(topics),
    ...checkSourceEmits({
      collect: read('scripts/observability/collect.mjs'),
      relay: read('scripts/observability/relay.mjs'),
    }),
  ];
  for (const error of errors) console.log(`FAIL  ${error}`);
  console.log(errors.length === 0
    ? 'observability static gate passed'
    : `\nobservability static gate: ${errors.length} failure(s)`);
  if (errors.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
