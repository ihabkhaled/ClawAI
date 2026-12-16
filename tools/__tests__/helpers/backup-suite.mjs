// The shared setup of the backup script tests (backup-scripts*.test.mjs): the file lists, the temporary worlds the
// scripts run in (removed when the test file ends) and the small readers. Split out so the suites can run in parallel.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { after } from 'node:test';

import { HOST_ID, makeWorld, readWorld, remoteRoot, remoteRuns } from './backup-fakes.mjs';

export const read = (path) => readFileSync(path, 'utf8');
export const scripts = [
  ...readdirSync('scripts/backup').map((name) => `scripts/backup/${name}`),
  ...readdirSync('infra/backup')
    .filter((name) => name.endsWith('.sh'))
    .map((name) => `infra/backup/${name}`),
];
export const allFiles = [
  ...scripts,
  ...readdirSync('infra/backup').map((name) => `infra/backup/${name}`),
  '.github/workflows/uptime-check.yml',
];

export const worlds = [];
export const world = (options) => {
  const dir = makeWorld(options);
  worlds.push(dir);
  return dir;
};
after(() => {
  for (const dir of worlds) {
    rmSync(dir, { recursive: true, force: true });
  }
});

export const output = (result) => `${result.stdout}\n${result.stderr}`;
export const onlyRun = (dir) => {
  const runs = remoteRuns(dir);
  assert.equal(runs.length, 1, `expected one run, got ${runs.join(', ')}`);
  return runs[0];
};
export const runFiles = (dir, id) => readdirSync(`${remoteRoot(dir)}/${id}`).sort();
export const status = (dir) => JSON.parse(readWorld(dir, 'state/status.json'));

export const HOST_FILE = `HOST-${HOST_ID}`;
export const EXPECTED_FILES = [
  HOST_FILE,
  'MANIFEST.sha256',
  'env.zst.age',
  'mongo__claw-mongodb__db__admin.archive.zst.age',
  'mongo__claw-mongodb__db__claw_audit.archive.zst.age',
  'mongo__claw-mongodb__db__claw_client_logs.archive.zst.age',
  'mongo__claw-mongodb__db__claw_server_logs.archive.zst.age',
  'pg__claw-firecrawl-postgres__db__claw_app.dump.zst.age',
  'pg__claw-firecrawl-postgres__globals.sql.zst.age',
  'pg__claw-pg-chat__db__claw_app.dump.zst.age',
  'pg__claw-pg-chat__globals.sql.zst.age',
  'rabbitmq__claw-rabbitmq__definitions.json.zst.age',
  'redis__claw-redis.rdb.zst.age',
  'volume__file-storage-data.tar.zst.age',
  'volume__watchdog-archive-data.tar.zst.age',
];
