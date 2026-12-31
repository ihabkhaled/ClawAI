import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// Every docker-entrypoint*.sh that runs `prisma7 migrate deploy` must fail loud: a broken
// migration may never be swallowed (`|| echo`, `|| true`, `|| :`), or the service boots on a
// stale schema.
function entrypoints() {
  const files = [repoPath('scripts', 'docker-entrypoint.prod.sh')];
  for (const dir of readdirSync(repoPath('apps'))) {
    for (const name of readdirSync(repoPath('apps', dir))) {
      if (/^docker-entrypoint.*\.sh$/u.test(name)) files.push(repoPath('apps', dir, name));
    }
  }
  return files.filter((file) => existsSync(file));
}

test('no entrypoint swallows a failed migrate deploy', () => {
  const offenders = [];
  for (const file of entrypoints()) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/u);
    lines.forEach((line, index) => {
      if (/^\s*#/u.test(line)) return;
      if (/migrate deploy[^\n]*\|\|\s*(echo|true|:)/u.test(line)) offenders.push(`${file}:${index + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test('every dev entrypoint that migrates retries a bounded number of times, then exits non-zero', () => {
  const dev = entrypoints().filter((file) => file.endsWith('docker-entrypoint.dev.sh'));
  let migrating = 0;
  for (const file of dev) {
    const source = readFileSync(file, 'utf8');
    if (!/prisma7 migrate deploy/u.test(source)) continue;
    migrating += 1;
    assert.match(source, /until npx prisma7 migrate deploy/u, `${file} must retry in an until loop`);
    assert.match(source, /max_attempts=\d+/u, `${file} must bound the retries`);
    assert.match(source, /migrate deploy failed after \$\{max_attempts\} attempts — exiting/u, `${file} must say why it exits`);
    assert.match(source, /exit 1/u, `${file} must exit non-zero`);
  }
  assert.ok(migrating >= 18, `expected at least 18 migrating dev entrypoints, found ${migrating}`);
});
