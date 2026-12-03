// file-service holds whole uploads, so its container is capped (2026-11-30) at a value measured
// with the cap applied (docs/04-backend/service-guide-file.md, "The container memory limit"). Both
// compose files carry the same cap, and the cap must leave room for the tmpfs it also pays for.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

const COMPOSE_FILES = ['docker-compose.dev.services.yml', 'docker-compose.prod.services.yml'];
const GIB = 1024;
/** Server, ffmpeg children and tmpfs under 35 large requests at once, MiB. */
const MEASURED_PEAK_MIB = 3669;

function fileServiceBlock(name) {
  const lines = readFileSync(repoPath('docker', name), 'utf8').split(/\r?\n/u);
  const start = lines.indexOf('  file-service:');
  assert.notEqual(start, -1, `${name}: no file-service`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}\S[^:]*:$/u.test(line));
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

for (const name of COMPOSE_FILES) {
  test(`${name} caps file-service memory with room above the measured peak`, () => {
    const block = fileServiceBlock(name);
    const limit = /^ {4}mem_limit: (\d+)g$/mu.exec(block);
    assert.ok(limit, 'file-service has no mem_limit in whole GiB');
    const limitMib = Number(limit[1]) * GIB;
    const tmpfs = /size=(\d+)g/u.exec(block);
    assert.ok(tmpfs, 'file-service has no sized tmpfs');
    // tmpfs is charged to the cap and the measured run filled 400 MiB of it: all of it must fit.
    assert.ok(limitMib >= MEASURED_PEAK_MIB + Number(tmpfs[1]) * GIB, `${limit[1]}g is too small`);
  });
}

// Production 2026-12-03: the staging tmpfs was root-owned mode 1700 while the server runs as nestjs, so
// every archive failed on mkdir. A tmpfs belongs to root unless the mount says otherwise.
test('the production staging tmpfs belongs to the user the server runs as', () => {
  const dockerfile = readFileSync(repoPath('apps', 'claw-file-service', 'Dockerfile'), 'utf8');
  const uid = /adduser --system --uid (\d+) nestjs/u.exec(dockerfile)?.[1];
  assert.ok(uid, 'the Dockerfile no longer creates the nestjs user this test reads');
  const mount = /^ {6}- \/tmp\/claw-zip-extraction:(\S+)$/mu.exec(
    fileServiceBlock('docker-compose.prod.services.yml'),
  )?.[1];
  assert.ok(mount, 'no staging tmpfs');
  assert.ok(mount.split(',').includes(`uid=${uid}`), `${mount} does not give the tmpfs to ${uid}`);
});

test('development and production use the same cap', () => {
  const caps = COMPOSE_FILES.map(
    (name) => /^ {4}mem_limit: (\S+)$/mu.exec(fileServiceBlock(name))?.[1],
  );
  assert.equal(caps[0], caps[1]);
});
