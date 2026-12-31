import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { baselineOf, databaseUrlVariable } from '../prisma/migrate-service.mjs';

// Rule 52: a service with a schema ships its migrations. file-generation-service had none until 2026-09-19: dev tables
// came from `db push`, while production's database held only the ledger, so every AI file request in production failed
// at its first insert.
const APPS = join(import.meta.dirname, '..', '..', 'apps');

const services = readdirSync(APPS).filter((app) =>
  existsSync(join(APPS, app, 'prisma', 'contract.prisma')),
);

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const folders = (path) =>
  readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
const migrationsOf = (app) =>
  folders(join(APPS, app, 'prisma', 'migrations', 'app'))
    .filter((name) => name !== 'refs')
    .sort();

test('the check looks at every Prisma service', () => {
  assert.ok(services.length >= 19, `found only ${services.length} services with a contract`);
});

test('every service has one baseline and complete migration folders', () => {
  for (const app of services) {
    const names = migrationsOf(app);
    assert.doesNotThrow(() => baselineOf(names), app);
    for (const name of names) {
      for (const file of ['migration.json', 'ops.json']) {
        const path = join(APPS, app, 'prisma', 'migrations', 'app', name, file);
        assert.ok(existsSync(path), `${app}: ${name} has no ${file}`);
      }
    }
  }
});

test('every service has one unbroken chain of migrations, with its ref and snapshots', () => {
  for (const app of services) {
    const migrations = join(APPS, app, 'prisma', 'migrations');
    let head = null;
    for (const name of migrationsOf(app)) {
      const { from, to } = readJson(join(migrations, 'app', name, 'migration.json'));
      assert.equal(from, head, `${app}: ${name} does not follow the migration before it`);
      assert.ok(existsSync(join(migrations, 'snapshots', to)), `${app}: ${name} has no snapshot`);
      head = to;
    }
    const ref = readJson(join(migrations, 'app', 'refs', 'db.json')).hash;
    // Prisma plans the next migration from this ref: behind the last one, it would fork the history.
    assert.equal(ref, head, `${app}: refs/db.json is not at the last migration`);
  }
});

test('every service names the Prisma 7 migrations a database must have', () => {
  for (const app of services) {
    const { prisma7Migrations } = readJson(join(APPS, app, 'prisma', 'adoption.json'));
    // Empty for a service born on Prisma 8.
    assert.ok(Array.isArray(prisma7Migrations), app);
    for (const name of prisma7Migrations) assert.match(name, /^\d{14}_\w+$/u, app);
  }
});

test('the migration connects with the same variable the service requires', () => {
  for (const app of services) {
    const variable = databaseUrlVariable(readFileSync(join(APPS, app, 'prisma.config.ts'), 'utf8'));
    const appConfig = readFileSync(
      join(APPS, app, 'src', 'app', 'config', 'app.config.ts'),
      'utf8',
    );
    assert.match(
      appConfig,
      new RegExp(`^\\s*${variable}: z\\.string\\(\\)(?!.*optional)`, 'mu'),
      `${app}: AppConfig does not require ${variable}`,
    );
  }
});

test('nothing written for Prisma 7 is left or has come back from another branch', () => {
  const leftovers = readdirSync(APPS).flatMap((app) => {
    const prisma = join(APPS, app, 'prisma');
    const migrations = join(prisma, 'migrations');
    const found = [];
    if (existsSync(join(prisma, 'schema.prisma'))) found.push(`${app}/prisma/schema.prisma`);
    if (existsSync(migrations)) {
      for (const name of folders(migrations)) {
        if (/^\d+_/u.test(name) && existsSync(join(migrations, name, 'migration.sql'))) {
          found.push(`${app}/prisma/migrations/${name}/migration.sql`);
        }
      }
    }
    return found;
  });
  assert.deepEqual(
    leftovers,
    [],
    'a migration written for Prisma 7 on another branch is never applied by Prisma 8: redo it in Prisma 8 ' +
      `(contract.prisma, then prisma migration plan). See docs/11-runbooks/runbook-prisma-8-migration.md: ${leftovers.join(', ')}`,
  );
});
