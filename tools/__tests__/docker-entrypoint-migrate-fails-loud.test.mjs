import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// Every docker-entrypoint*.sh that migrates must fail loud: a broken migration may never be
// swallowed (`|| echo`, `|| true`, `|| :`), or the service boots on a stale schema.
const MIGRATE = /(?:npm run migrate|migrate-service\.mjs)/u;

function entrypoints() {
  const files = [repoPath('scripts', 'docker-entrypoint.prod.sh')];
  for (const dir of readdirSync(repoPath('apps'))) {
    for (const name of readdirSync(repoPath('apps', dir))) {
      if (/^docker-entrypoint.*\.sh$/u.test(name)) files.push(repoPath('apps', dir, name));
    }
  }
  return files.filter((file) => existsSync(file));
}

const code = (file) =>
  readFileSync(file, 'utf8')
    .split(/\r?\n/u)
    .filter((line) => !/^\s*#/u.test(line))
    .join('\n');

test('no entrypoint swallows a failed migration, or still calls Prisma 7', () => {
  const offenders = entrypoints().filter(
    (file) =>
      /(?:npm run migrate|migrate-service\.mjs)[^\n]*\|\|\s*(?:echo|true|:)/u.test(code(file)) ||
      /migrate deploy/u.test(code(file)),
  );
  assert.deepEqual(offenders, []);
});

test('every dev entrypoint of a Prisma service retries a bounded number of times, then exits non-zero', () => {
  const apps = readdirSync(repoPath('apps')).filter((app) =>
    existsSync(repoPath('apps', app, 'prisma', 'contract.prisma')),
  );
  assert.ok(apps.length >= 19, `expected at least 19 Prisma services, found ${apps.length}`);
  for (const app of apps) {
    const file = repoPath('apps', app, 'docker-entrypoint.dev.sh');
    const source = code(file);
    assert.match(source, /until npm run migrate/u, `${file} must retry in an until loop`);
    assert.match(source, /max_attempts=\d+/u, `${file} must bound the retries`);
    assert.match(
      source,
      /migration failed after \$\{max_attempts\} attempts — exiting/u,
      `${file} must say why it exits`,
    );
    assert.match(source, /exit 1/u, `${file} must exit non-zero`);
    const { scripts } = JSON.parse(readFileSync(repoPath('apps', app, 'package.json'), 'utf8'));
    assert.equal(scripts.migrate, 'node ../../tools/prisma/migrate-service.mjs', app);
  }
});

test('the production entrypoint stops at once on a refused database and after bounded retries', () => {
  const source = code(repoPath('scripts', 'docker-entrypoint.prod.sh'));
  assert.match(source, /^set -e$/mu);
  assert.match(source, /until node tools\/prisma\/migrate-service\.mjs; do/u);
  assert.match(source, /if \[ "\$\?" -eq 2 \]; then\s+echo [^\n]+\s+exit 1/u);
  assert.match(source, /if \[ "\$attempt" -ge "\$max_attempts" \]; then\s+echo [^\n]+\s+exit 1/u);
  assert.match(source, MIGRATE);
});
