import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Rule 75: a service that has a Dockerfile must be in the dev and prod services compose files, or this fails. The
// security-watchdog service was built, tested and given a dashboard while no compose file named it; nothing checked
// that "built" meant "running". Add the service everywhere (skills/add-a-new-service.md) instead of adding an exception.
const root = path.resolve(import.meta.dirname, '..', '..');
const appsDir = path.join(root, 'apps');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const prodServices = read('docker/docker-compose.prod.services.yml');
const devServices = read('docker/docker-compose.dev.services.yml');
const manifest = read('scripts/prod-required-env.manifest');

// A workspace that is not a backend service of this stack, with the reason.
const NOT_A_STACK_SERVICE = new Map([
  ['claw-coding-agent', 'a separate extension repository (submodule)'],
]);

const servicesWithDockerfile = fs
  .readdirSync(appsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('claw-'))
  .map((entry) => entry.name)
  .filter((name) => fs.existsSync(path.join(appsDir, name, 'Dockerfile')))
  .filter((name) => !NOT_A_STACK_SERVICE.has(name));

test('there is at least one service to check', () => {
  assert.ok(servicesWithDockerfile.length > 10);
});

for (const name of servicesWithDockerfile) {
  test(`${name} is in the dev and prod services compose files`, () => {
    assert.ok(
      prodServices.includes(`apps/${name}/`),
      `${name} is missing from docker-compose.prod.services.yml`,
    );
    assert.ok(
      devServices.includes(`apps/${name}/`),
      `${name} is missing from docker-compose.dev.services.yml`,
    );
  });
}

test('the security watchdog has its own datastore password rule in the production env manifest', () => {
  assert.match(manifest, /^security-watchdog\|WATCHDOG_MONGO_PASSWORD\|password/m);
});

// The rest of the places a running service must be known to (skills/add-a-new-service.md sections 8, 9, 2).
const healthConstants = read(
  'apps/claw-health-service/src/modules/health/constants/health.constants.ts',
);
const statusPageConstants = read(
  'apps/claw-health-service/src/modules/health/constants/status-page.constants.ts',
);
const coverageFloors = JSON.parse(read('tools/coverage/thresholds.json')).floors;
// Not probed by health-service: the checker itself and the web app.
const NOT_HEALTH_PROBED = new Set(['claw-health-service', 'claw-frontend']);
// On a network health-service must never join, so its one caller reports it: health-service must have that row
// (DEPENDENCY_PROBES) and the caller must answer the key. As strict as a SERVICE_URLS entry, one hop longer.
const REPORTED_BY_ITS_CALLER = new Map([
  ['claw-convert-worker', { source: 'file-service', key: 'convertWorker' }],
]);

for (const name of servicesWithDockerfile) {
  const key = name.replace(/^claw-/u, '');
  if (!NOT_HEALTH_PROBED.has(name)) {
    test(`${name} is probed by health-service and shown on the status page`, () => {
      const reporter = REPORTED_BY_ITS_CALLER.get(name);
      if (reporter === undefined) {
        assert.ok(healthConstants.includes(`'${key}':`), `${key} is missing from SERVICE_URLS`);
      } else {
        const row = `{ name: '${key}', source: '${reporter.source}', key: '${reporter.key}' }`;
        assert.ok(healthConstants.includes(row), `DEPENDENCY_PROBES has no ${row}`);
        const caller = read(
          `apps/claw-${reporter.source}/src/modules/health/services/health.service.ts`,
        );
        assert.match(
          caller,
          new RegExp(`\\b${reporter.key}\\b`, 'u'),
          `${reporter.source} does not report ${reporter.key} in its health body`,
        );
      }
      assert.ok(
        statusPageConstants.includes(`'${key}'`),
        `${key} is missing from the status page groups`,
      );
    });
  }
  test(`${name} takes the shared Node version and has a coverage floor`, () => {
    // Dependabot cannot bump a build arg, so `.nvmrc` keeps every base image current.
    assert.match(
      read(`apps/${name}/Dockerfile`),
      /^FROM node:\$\{NODE_VERSION\}-/mu,
      `${name} does not take its Node version from .nvmrc`,
    );
    assert.ok(
      coverageFloors[name] !== undefined,
      `${name} is missing from tools/coverage/thresholds.json`,
    );
  });
}
