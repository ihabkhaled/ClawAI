import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// A failed deployment puts the previous images back but never reverses a migration. The previous client refuses a
// whole query when one row holds an enum value it does not know: auth-service, rolled back past FILE_TRANSFORM, could
// read no plan at all (2026-12-22). So the value and the rows that use it land in two releases (expand, then use). For
// going back further, or when one release carries both, the second migration ships scripts/rollback/<migration>.sql;
// the deployer names it, a person runs it.
//
// Two kinds of file. `<14 digits>_name.sql` belongs to a Prisma 7 migration, which Prisma 8 folded into the baseline:
// only the file itself can be checked. Every other file belongs to a Prisma 8 migration (migrations/app/<name>).

const ROLLBACK_DIR = 'scripts/rollback';
const PRISMA_7_NAME = /^\d{14}_\w+$/u;

const services = readdirSync(repoPath('apps'))
  .map((app) => `apps/${app}`)
  .filter((dir) => existsSync(repoPath(dir, 'prisma/adoption.json')));

/** Every Prisma 8 migration after a baseline, with the SQL of its ops.json. */
const migrations = services.flatMap((service) =>
  readdirSync(repoPath(service, 'prisma/migrations/app'))
    .filter((name) => name !== 'refs' && !name.endsWith('_baseline'))
    .map((name) => ({
      service,
      name,
      sql: JSON.parse(
        readFileSync(repoPath(service, 'prisma/migrations/app', name, 'ops.json'), 'utf8'),
      )
        .flatMap((operation) => operation.execute.map((step) => step.sql))
        .join(';\n'),
    })),
);

const rollbackFiles = readdirSync(repoPath(ROLLBACK_DIR));

const withoutComments = (text) => text.replaceAll(/--.*$/gmu, '');
const readRollback = (file) => readFileSync(repoPath(ROLLBACK_DIR, file), 'utf8');

const addedValues = (sql) =>
  [...sql.matchAll(/ADD VALUE (?:IF NOT EXISTS )?'([^']+)'/gu)].map((match) => match[1]);

const writesRows = (sql) => /\b(?:INSERT\s+INTO|UPDATE\s+"|DELETE\s+FROM)/iu.test(sql);

test('the detectors see an added value and a row write', () => {
  assert.deepEqual(addedValues(`ALTER TYPE "public"."K" ADD VALUE IF NOT EXISTS 'NEW'`), ['NEW']);
  assert.ok(writesRows('UPDATE "public"."plans" SET "a" = 1'));
  assert.ok(!writesRows('ALTER TABLE "t" ADD CONSTRAINT "f" FOREIGN KEY ("a") ON UPDATE CASCADE'));
});

test('a migration that adds an enum value writes no rows, so it can land one release earlier', () => {
  const mixed = migrations
    .filter(({ sql }) => addedValues(sql).length > 0 && writesRows(sql))
    .map(({ service, name }) => `${service}: ${name}`);
  assert.deepEqual(mixed, [], 'split it: the value in one migration, the rows in the next release');
});

test('every new enum value is taken out by a rollback file, also one only the new code writes', () => {
  const taken = rollbackFiles.map((file) => withoutComments(readRollback(file))).join('\n');
  const missing = migrations.flatMap(({ service, name, sql }) =>
    addedValues(sql)
      .filter((value) => !taken.includes(`'${value}'`))
      .map((value) => `${service}: ${name}: ${value}`),
  );
  assert.deepEqual(missing, [], `write ${ROLLBACK_DIR}/<migration>.sql for these`);
});

for (const file of rollbackFiles) {
  const name = basename(file, '.sql');
  const prisma7 = PRISMA_7_NAME.test(name);

  test(`${ROLLBACK_DIR}/${file} belongs to a migration`, () => {
    if (!prisma7) {
      assert.ok(
        migrations.some((migration) => migration.name === name),
        'no migration has this name',
      );
      return;
    }
    const covered = services.some((service) => {
      const { prisma7Migrations } = JSON.parse(
        readFileSync(repoPath(service, 'prisma/adoption.json'), 'utf8'),
      );
      return prisma7Migrations.includes(name);
    });
    assert.ok(covered, 'no Prisma 7 release has this migration: no database ever applied it');
  });

  test(`${ROLLBACK_DIR}/${file} loses no row and can run twice`, () => {
    const raw = readRollback(file);
    const sql = withoutComments(raw);
    if (prisma7) {
      assert.match(raw, /^-- Only for a database still on Prisma 7:/u);
      assert.match(raw, /docs\/11-runbooks\/runbook-prisma-8-migration\.md/u);
      assert.ok(
        sql.includes(`DELETE FROM "_prisma_migrations" WHERE "migration_name" = '${name}'`),
        'it must forget the migration, or Prisma 7 never puts the rows back',
      );
    }
    assert.doesNotMatch(sql, /\b(?:DROP|TRUNCATE|ALTER)\b/iu, 'it takes rows out, never structure');
    assert.doesNotMatch(sql, /CREATE TABLE (?!IF NOT EXISTS)/u, 'safe to run twice');
    const aside = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS "(rolled_back_\w+)"/gu)].map(
      (match) => match[1],
    );
    assert.ok(aside.length > 0, 'it must keep what it takes out');
    for (const [, source] of sql.matchAll(/DELETE FROM "(?!_prisma_migrations")(\w+)"/gu)) {
      assert.ok(aside.includes(`rolled_back_${source}`), `rows of ${source} would be lost`);
    }
  });
}

test('the deployer names these files on both ways back, and runs none', () => {
  const deployer = readFileSync(repoPath('scripts/deploy-prod.sh'), 'utf8');
  assert.match(deployer, /report_unreadable_rows "\$DEPLOYMENT_TARGET_SHA"/u, 'a failed release');
  assert.match(
    deployer,
    /report_unreadable_rows "\$old_sha"/u,
    'an older commit deployed on purpose',
  );
});
