import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// incident-service (Wolverine B4) may sit in the repository while the production .env knows nothing of it: a deploy
// must then neither build it, nor ask for its values, nor fail to read the compose files. These tests are that promise.
const read = (path) => readFileSync(repoPath(path), 'utf8').replaceAll('\r\n', '\n');
const prodServicesText = read('docker/docker-compose.prod.services.yml');
const prodServices = parse(prodServicesText, { merge: true }).services;
const prodDatabasesText = read('docker/docker-compose.prod.databases.yml');
const prodDatabases = parse(prodDatabasesText, { merge: true }).services;
const manifest = read('scripts/prod-required-env.manifest');
const deployScript = read('scripts/deploy-prod.sh');
const clawScript = read('scripts/claw.sh');

const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bashBinary = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';
const toBashPath = (path) => path.replaceAll('\\', '/');

function bashFunction(name) {
  const start = deployScript.indexOf(`\n${name}() {`);
  assert.ok(start > -1, `${name} is missing from deploy-prod.sh`);
  return deployScript.slice(start + 1, deployScript.indexOf('\n}\n', start) + 2);
}

function bash(lines) {
  const result = spawnSync(bashBinary, ['-c', lines.join('\n')], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.replaceAll('\r', '');
}

/** The services a broad-impact deploy would build, for a production .env with this content. */
function plannedServices(envContent) {
  const root = mkdtempSync(join(tmpdir(), 'claw-plan-incident-'));
  try {
    mkdirSync(join(root, 'docker'), { recursive: true });
    mkdirSync(join(root, '.ai', 'manifests'), { recursive: true });
    writeFileSync(join(root, 'docker', 'docker-compose.prod.services.yml'), prodServicesText);
    writeFileSync(
      join(root, '.ai', 'manifests', 'workspace-dependency-graph.json'),
      '{"edges":[]}\n',
    );
    writeFileSync(join(root, '.env'), envContent);
    writeFileSync(join(root, 'changed.txt'), 'docker/docker-compose.prod.services.yml\n');
    const env = { ...process.env, CLAW_DEPLOY_ROOT: toBashPath(root), CLAW_LOCAL_AI: 'false' };
    delete env.CLAW_INCIDENT_SERVICE;
    const result = spawnSync(
      bashBinary,
      [
        'scripts/deploy-prod.sh',
        '--plan',
        '--changed-files',
        toBashPath(join(root, 'changed.txt')),
      ],
      { cwd: repoPath(), encoding: 'utf8', env },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout
      .replaceAll('\r', '')
      .split('\n')
      .map((line) => line.trim());
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('both production containers sit behind the incident profile and nothing unprofiled waits for them', () => {
  assert.deepEqual(prodServices['incident-service'].profiles, ['incident']);
  assert.deepEqual(prodDatabases['pg-incident'].profiles, ['incident']);
  for (const [name, service] of Object.entries({ ...prodServices, ...prodDatabases })) {
    if (service.profiles?.includes('incident')) continue;
    const waitsFor = Array.isArray(service.depends_on)
      ? service.depends_on
      : Object.keys(service.depends_on ?? {});
    for (const target of ['incident-service', 'pg-incident']) {
      assert.ok(!waitsFor.includes(target), `${name} depends on the optional ${target}`);
    }
  }
});

test('no compose file REQUIRES an incident variable: interpolation runs before profiles', () => {
  for (const text of [prodServicesText, prodDatabasesText]) {
    assert.doesNotMatch(text, /\$\{(?:PG_INCIDENT|INCIDENT)_[A-Z_]+:?\?/u);
  }
});

test('a deploy leaves incident-service out unless the .env turns it on', () => {
  for (const off of [
    'JWT_SECRET=x\n',
    'CLAW_INCIDENT_SERVICE=false\n',
    'CLAW_INCIDENT_SERVICE=\n',
  ]) {
    const planned = plannedServices(off);
    assert.ok(planned.includes('health-service'), 'the broad plan has the ordinary services');
    assert.ok(!planned.includes('incident-service'), JSON.stringify(off));
  }
  assert.ok(plannedServices('CLAW_INCIDENT_SERVICE=true\r\n').includes('incident-service'));
});

test('only incident-service has incident rules, and no rule can switch it on', () => {
  const rules = manifest.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
  const incident = rules.filter((line) => /incident/iu.test(line));
  assert.ok(incident.length >= 5);
  for (const rule of incident) assert.match(rule, /^incident-service\|/u);
  assert.ok(!rules.some((line) => line.includes('CLAW_INCIDENT_SERVICE')));
  assert.equal(
    prodServices['health-service'].environment.INCIDENT_SERVICE_URL,
    'https://incident-service:4024',
  );
});

test('switched on and not healthy, the service is planned once, with health-service', () => {
  const run = (buildable, state, planned) =>
    bash([
      'set -eu',
      'TMP_DIR="$(mktemp -d)"',
      `printf '%s\\n' ${buildable} >"$TMP_DIR/buildable"`,
      'INCIDENT_SERVICE=incident-service',
      `PLAN_SERVICES=(${planned})`,
      `PLAN_BUILD_SERVICES=(${planned})`,
      `database_container_state() { printf '%s' '${state}'; }`,
      bashFunction('plan_pending_incident_service'),
      'plan_pending_incident_service',
      'printf "%s|%s" "${PLAN_SERVICES[*]-}" "${PLAN_BUILD_SERVICES[*]-}"',
      'rm -rf "$TMP_DIR"',
    ]);
  const on = 'health-service incident-service';
  assert.equal(
    run(on, 'absent', ''),
    'incident-service health-service|incident-service health-service',
  );
  assert.equal(
    run(on, 'absent', 'health-service'),
    'health-service incident-service|health-service incident-service',
  );
  assert.equal(run(on, 'healthy', ''), '|', 'a running service is left to the diff');
  assert.equal(
    run(on, 'exited', ''),
    'incident-service health-service|incident-service health-service',
    'a container left behind by a failed first start is planned again',
  );
  assert.equal(
    run(on, 'unhealthy', ''),
    'incident-service health-service|incident-service health-service',
  );
  assert.equal(run('health-service', 'absent', ''), '|', 'switched off: never planned');
});

test('claw.sh reads the same switch and tears the profile down', () => {
  assert.match(clawScript, /CLAW_INCIDENT_SERVICE/u);
  assert.equal(clawScript.match(/local-ai,highlight-scan,incident,/gu)?.length, 2);
});

test('the process that parses hostile reports is not given the keys it never needs', () => {
  const { environment, cap_drop: dropped } = prodServices['incident-service'];
  for (const key of ['ENCRYPTION_KEY', 'PLUGIN_ENCRYPTION_KEY', 'PAYMENT_TOKEN_ENCRYPTION_KEY']) {
    assert.equal(environment[key], '', key);
  }
  assert.deepEqual(dropped, ['ALL']);
});
