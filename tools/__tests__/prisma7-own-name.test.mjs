import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// ADR-360: Prisma 7 runs as `prisma7`; the `prisma` package is Prisma 8, which can neither
// generate these clients nor run these migrations.
const services = readdirSync(repoPath('apps')).filter((app) =>
  existsSync(repoPath('apps', app, 'prisma', 'schema.prisma')),
);
const manifest = (...path) => JSON.parse(readFileSync(repoPath(...path, 'package.json'), 'utf8'));

test('every Prisma service ships the Prisma 7 CLI in production and names it in its scripts', () => {
  assert.ok(services.length >= 19, `found only ${services.length} Prisma services`);
  for (const app of services) {
    const { dependencies, scripts } = manifest('apps', app);
    // Not a dev dependency: the production entrypoint runs `prisma7 migrate deploy`.
    assert.ok(dependencies['@prisma/prisma7'], `${app}: @prisma/prisma7 must be in dependencies`);
    assert.equal(scripts['prisma:generate'], 'prisma7 generate', app);
    for (const [name, script] of Object.entries(scripts)) {
      assert.doesNotMatch(script, /\bprisma (?:generate|migrate|db)\b/u, `${app}: ${name}`);
    }
    assert.ok(existsSync(repoPath('apps', app, 'prisma7.config.ts')), `${app}: prisma7.config.ts`);
    assert.ok(
      !existsSync(repoPath('apps', app, 'prisma.config.ts')),
      `${app}: prisma.config.ts is for Prisma 8`,
    );
  }
});

test('no workspace installs Prisma 8, which npm would put into every production image', () => {
  const lock = JSON.parse(readFileSync(repoPath('package-lock.json'), 'utf8')).packages;
  const found = Object.entries(lock).filter(([path]) => path.endsWith('node_modules/prisma'));
  assert.ok(found.length > 0);
  for (const [path, { version }] of found) assert.match(version, /^7\./u, path);
});

test('the production entrypoint calls the Prisma 7 CLI', () => {
  const entrypoint = readFileSync(repoPath('scripts', 'docker-entrypoint.prod.sh'), 'utf8');
  assert.match(entrypoint, /^PRISMA=\.\/node_modules\/\.bin\/prisma7$/mu);
});
