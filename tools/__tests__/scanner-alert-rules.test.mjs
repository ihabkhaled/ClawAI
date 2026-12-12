import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// ADR-268 addendum. The virus-scanner alert rules are Prometheus rules next to prometheus.yml. Without a
// mount they are never read, and a rule that names a metric nobody exports never fires, so this ties the
// file to the config, both compose files and the code that exports the series.
const RULES = 'infra/prometheus/rules/scanner.rules.yml';
const RULE_TESTS = 'infra/prometheus/rule-tests/scanner.rules.test.yml';
const COMPOSE = [
  'docker/docker-compose.dev.services.yml',
  'docker/docker-compose.prod.services.yml',
];
const read = (relative) => fs.readFileSync(repoPath(relative), 'utf8');
const rules = parse(read(RULES)).groups.flatMap((group) => group.rules);
const byName = (name) => rules.find((rule) => rule.alert === name);

test('prometheus.yml loads every file of the rules directory', () => {
  const config = parse(read('infra/prometheus/prometheus.yml'));
  assert.deepEqual(config.rule_files, ['/etc/prometheus/rules/*.yml']);
});

for (const relative of COMPOSE) {
  test(`${relative} mounts the rules directory, read only`, () => {
    const volumes = parse(read(relative)).services.prometheus.volumes;
    assert.ok(
      volumes.includes('../infra/prometheus/rules:/etc/prometheus/rules:ro'),
      'prometheus must mount infra/prometheus/rules at /etc/prometheus/rules',
    );
  });
}

test('the rules live under the directory the deploy script recreates prometheus for', () => {
  const script = read('scripts/deploy-prod.sh');
  assert.match(script, /'infra\/prometheus\|prometheus'/u);
});

test('the three scanner alerts exist and have the severity labels', () => {
  assert.deepEqual(rules.map((rule) => rule.alert).sort(), [
    'ClawVirusScannerDown',
    'ClawVirusScannerSignaturesOld',
    'ClawVirusScansFailing',
  ]);
  for (const rule of rules) {
    assert.ok(['critical', 'warning'].includes(rule.labels.severity), rule.alert);
    assert.ok(rule.annotations.summary && rule.annotations.description, rule.alert);
  }
});

// The mail waits SCANNER_ALERT_DOWN_AFTER_MS; a rule that fires sooner would cry wolf at the daily reload.
test('a scanner alert never fires sooner than the operator mail waits', () => {
  const constants = read(
    'apps/claw-health-service/src/modules/health/constants/scanner-alert.constants.ts',
  );
  const waitMs = Number(
    /SCANNER_ALERT_DOWN_AFTER_MS\s*=\s*([\d_]+)/u.exec(constants)?.[1].replaceAll('_', ''),
  );
  assert.ok(waitMs > 0);
  for (const name of ['ClawVirusScannerDown', 'ClawVirusScansFailing']) {
    const minutes = Number(/^(\d+)m$/u.exec(byName(name).for)?.[1]);
    assert.ok(
      minutes * 60_000 >= waitMs,
      `${name} fires after ${byName(name).for}, sooner than the mail`,
    );
  }
});

test('the scanner rows are the rows health-service watches', () => {
  const constants = read(
    'apps/claw-health-service/src/modules/health/constants/scanner-alert.constants.ts',
  );
  const watched = [...constants.matchAll(/row:\s*'([^']+)'/gu)].map((match) => match[1]);
  const expr = byName('ClawVirusScannerDown').expr + byName('ClawVirusScannerSignaturesOld').expr;
  for (const row of watched) {
    assert.ok(expr.includes(row), `${row} is watched by the mail but by no rule`);
  }
});

test('the series the rules read are exported by the code', () => {
  const exporter = read(
    'apps/claw-health-service/src/modules/health/constants/metrics.constants.ts',
  );
  assert.match(exporter, /METRIC_SERVICE_UP = 'claw_service_up'/u);
  const fileMetrics = read(
    'apps/claw-file-service/src/modules/metrics/constants/file-media-metrics.constants.ts',
  );
  assert.match(fileMetrics, /name: 'claw_file_antivirus_scans_total'/u);
  const outcomes = read('apps/claw-file-service/src/common/enums/clam-scan-outcome.enum.ts');
  for (const outcome of ['unavailable', 'unexpected', 'disabled']) {
    assert.ok(outcomes.includes(`'${outcome}'`), `ClamScanOutcome has no ${outcome}`);
  }
});

test('the rule file is not itself matched as a test file by the rules glob', () => {
  assert.ok(!fs.readdirSync(path.dirname(repoPath(RULES))).some((name) => name.includes('.test.')));
});

// The real rule engine, when it can be run: promtool ships in the prometheus image the stack uses.
const image = parse(read(COMPOSE[1])).services.prometheus.image;
const docker = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
  encoding: 'utf8',
});
test(
  'promtool passes the scanner rule unit tests',
  { skip: docker.status === 0 ? false : 'SKIPPED: docker is not available, run promtool by hand' },
  () => {
    const dir = path.dirname(repoPath('infra/prometheus/prometheus.yml'));
    const run = spawnSync(
      'docker',
      [
        'run',
        '--rm',
        '--entrypoint',
        'promtool',
        '-v',
        `${dir}:/p:ro`,
        image,
        'test',
        'rules',
        '/p/rule-tests/scanner.rules.test.yml',
      ],
      { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } },
    );
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  },
);
