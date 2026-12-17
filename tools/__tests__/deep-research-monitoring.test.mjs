import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// The Deep research alert rules and dashboard may only name research metrics that research-service really exposes.
// The worker has no HTTP server, so its counters cannot be scraped: these are database-backed gauges served by the API,
// declared in deep-gauges.constants.ts (or an older series in research-metrics.constants.ts). A rule on a series
// nobody exports never fires and reads as "all is well".
// A Windows checkout has CRLF line ends; the patterns below are written for LF.
const read = (relative) => fs.readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');
const declared =
  read('apps/claw-research-service/src/modules/deep-research/constants/deep-gauges.constants.ts') +
  read('apps/claw-research-service/src/modules/metrics/constants/research-metrics.constants.ts');
const files = [
  'infra/prometheus/rules/deep-research.rules.yml',
  'infra/grafana/dashboards/claw-deep-research.json',
];
const tests = read('infra/prometheus/rule-tests/deep-research.rules.test.yml');

test('every research metric named by the Deep research alerts and dashboard is declared in code', () => {
  for (const file of files) {
    const names = new Set(read(file).match(/claw_research_[a-z_0-9]+/gu));
    assert.ok(names.size >= 5, `${file} queries almost nothing`);
    for (const name of names) {
      const base = name.replace(/_(?:bucket|sum|count)$/u, '');
      assert.ok(declared.includes(`'${base}'`), `${file}: ${name} is not declared`);
    }
  }
});

test('the dashboard reads the provisioned datasource', () => {
  const dashboard = JSON.parse(read(files[1]));
  assert.equal(dashboard.uid, 'claw-deep-research');
  for (const panel of dashboard.panels) {
    assert.equal(panel.datasource?.uid, 'claw-prometheus', panel.title);
  }
});

test('every alert has a promtool test that makes it fire', () => {
  const rules = parse(read(files[0])).groups.flatMap((group) => group.rules);
  assert.ok(rules.length >= 9);
  for (const rule of rules) {
    assert.match(
      tests,
      new RegExp(`alertname: ${rule.alert}\\n\\s+exp_alerts:\\n\\s+- exp_labels`, 'u'),
      `${rule.alert} has no firing test`,
    );
  }
});
