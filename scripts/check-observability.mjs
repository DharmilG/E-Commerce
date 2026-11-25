#!/usr/bin/env node
/**
 * Static gate for inf-005. No stack needed: an alarm that names a series the
 * collector never emits is worse than no alarm, so prove the wiring here and
 * leave only the live reads to the runtime.
 *
 *   node scripts/check-observability.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SERIES } from './observability/collect.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));

/** Markdown headings -> GitHub-style anchors, so the check reads the doc as a reader does. */
export function runbookAnchors(markdown) {
  return new Set(markdown.split(/\r?\n/)
    .filter((line) => /^#{1,6}\s/.test(line))
    .map((line) => line.replace(/^#{1,6}\s+/, '').trim().toLowerCase().replace(/\s+/g, '-')));
}

export function checkAlarms(alarms, runbook) {
  const errors = [];
  const anchors = runbookAnchors(runbook);
  for (const rule of alarms.rules ?? []) {
    if (!SERIES[rule.metric]) errors.push(`${rule.id} references unknown metric ${rule.metric}`);
    if (!rule.condition || !rule.severity) errors.push(`${rule.id} is missing condition/severity`);
    const anchor = rule.runbook.split('#').at(-1).toLowerCase();
    if (!anchors.has(anchor)) errors.push(`${rule.id} runbook anchor missing: ${anchor}`);
  }
  return errors;
}

export function checkDashboards(files, load) {
  const errors = [];
  const transports = new Set();
  for (const file of files) {
    const body = load(`observability/dashboards/${file}`);
    if (!body.panels?.length) errors.push(`${file} has no panels`);
    transports.add(body.transport);
    for (const panel of body.panels ?? []) {
      if (!SERIES[panel.metric]) errors.push(`${file}: ${panel.title} uses unknown metric ${panel.metric}`);
      if (!panel.title || !panel.unit) errors.push(`${file}: panel missing title/unit`);
    }
  }
  for (const expected of ['kafka', 'sqs', 'outbox']) {
    if (!transports.has(expected)) errors.push(`missing ${expected} dashboard`);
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

export function checkSourceEmits(source) {
  const errors = [];
  for (const name of Object.keys(SERIES)) {
    if (!source.includes(name)) errors.push(`collector never emits ${name}`);
  }
  return errors;
}

function main() {
  const dashboards = readdirSync(new URL('../observability/dashboards', import.meta.url))
    .filter((file) => file.endsWith('.json'));
  const errors = [
    ...checkAlarms(json('observability/alarms.json'), read('observability/RUNBOOK.md')),
    ...checkDashboards(dashboards, json),
    ...checkTopics(json('observability/topics.json')),
    ...checkSourceEmits(read('scripts/observability/collect.mjs')),
  ];
  for (const error of errors) console.log(`FAIL  ${error}`);
  console.log(errors.length === 0
    ? 'observability static gate passed'
    : `\nobservability static gate: ${errors.length} failure(s)`);
  if (errors.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
