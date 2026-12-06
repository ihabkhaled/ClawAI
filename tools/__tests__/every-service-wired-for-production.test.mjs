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
const NOT_A_STACK_SERVICE = new Map([['claw-coding-agent', 'a separate extension repository (submodule)']]);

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
    assert.ok(prodServices.includes(`apps/${name}/`), `${name} is missing from docker-compose.prod.services.yml`);
    assert.ok(devServices.includes(`apps/${name}/`), `${name} is missing from docker-compose.dev.services.yml`);
  });
}

test('the security watchdog has its own datastore password rule in the production env manifest', () => {
  assert.match(manifest, /^security-watchdog\|WATCHDOG_MONGO_PASSWORD\|password/m);
});
