import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// A failed deployment puts the previous images back but never reverses a migration. The previous Prisma client refuses
// a whole query when one row holds an enum value it does not know: auth-service, rolled back past FILE_TRANSFORM, could
// read no plan at all (2026-12-22). So the value and the rows that use it land in two releases (expand, then use): the
// release a failed deployment goes back to then reads them, with nothing to run. For going back further, or when one
// release carries both, the second migration ships scripts/rollback/<migration>.sql; the deployer names it, a person runs it.

const ROLLBACK_DIR = 'scripts/rollback';
// Older migrations are deployed; nothing rolls back past them.
const FIRST_CHECKED = '20261222';

const migrations = readdirSync(repoPath('apps'))
  .map((app) => `apps/${app}/prisma/migrations`)
  .filter((dir) => existsSync(repoPath(dir)))
  .flatMap((dir) =>
    readdirSync(repoPath(dir), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({
        dir,
        name: entry.name,
        sql: withoutComments(`${dir}/${entry.name}/migration.sql`),
      })),
  );

function withoutComments(path) {
  return readFileSync(repoPath(path), 'utf8').replaceAll(/--.*$/gmu, '');
}

/** The enum values a service's checked migrations add to types its previous release already has. */
const newValuesOf = (service) =>
  migrations
    .filter(({ dir, name }) => dir === service && name >= FIRST_CHECKED)
    .flatMap(({ sql }) => [...sql.matchAll(/ADD VALUE (?:IF NOT EXISTS )?'([^']+)'/gu)])
    .map((match) => match[1]);

/** What the rollback files of a service's migrations say, without comments. */
const rollbackSqlOf = (service) =>
  migrations
    .filter(
      ({ dir, name }) => dir === service && existsSync(repoPath(`${ROLLBACK_DIR}/${name}.sql`)),
    )
    .map(({ name }) => withoutComments(`${ROLLBACK_DIR}/${name}.sql`))
    .join('\n');

/** The enum values this service's checked migrations add that `migration` also writes into rows. */
function newValuesWritten(migration) {
  const added = newValuesOf(migration.dir);
  const writes = migration.sql.split(';').filter((s) => /\b(?:INSERT\s+INTO|UPDATE)\b/iu.test(s));
  return added.filter((value) => writes.some((statement) => statement.includes(`'${value}'`)));
}

test('a migration that adds an enum value writes no rows, so it can land one release earlier', () => {
  const mixed = migrations
    .filter(({ name, sql }) => name >= FIRST_CHECKED && sql.includes('ADD VALUE'))
    .filter(({ sql }) => /\b(?:INSERT\s+INTO|UPDATE\s+"|DELETE\s+FROM)/iu.test(sql))
    .map(({ dir, name }) => `${dir}/${name}`);
  assert.deepEqual(mixed, [], 'split it: the value in one migration, the rows in the next release');
});

test('a migration that writes rows with a new enum value ships the SQL that takes them out', () => {
  const missing = migrations
    .filter(({ name }) => name >= FIRST_CHECKED)
    .filter((migration) => newValuesWritten(migration).length > 0)
    .filter(({ name }) => !existsSync(repoPath(`${ROLLBACK_DIR}/${name}.sql`)))
    .map(({ dir, name }) => `${dir}/${name}`);
  assert.deepEqual(missing, [], `write ${ROLLBACK_DIR}/<migration>.sql for these`);
});

test('every new enum value is taken out by a rollback file, also one only the new code writes', () => {
  const missing = [...new Set(migrations.map(({ dir }) => dir))].flatMap((service) => {
    const sql = rollbackSqlOf(service);
    return newValuesOf(service)
      .filter((value) => !sql.includes(`'${value}'`))
      .map((value) => `${service}: ${value}`);
  });
  assert.deepEqual(
    missing,
    [],
    `the previous image cannot read a row with these; see ${ROLLBACK_DIR}`,
  );
});

test('the check sees the migration it was written for', () => {
  const allowance = migrations.find(({ name }) => name.endsWith('plan_file_transform_allowance'));
  assert.deepEqual(newValuesWritten(allowance), ['FILE_TRANSFORM']);
});

for (const file of readdirSync(repoPath(ROLLBACK_DIR))) {
  test(`${ROLLBACK_DIR}/${file} belongs to a migration and lets the next release run it again`, () => {
    const name = basename(file, '.sql');
    const sql = withoutComments(`${ROLLBACK_DIR}/${file}`);
    const migration = migrations.find((candidate) => candidate.name === name);
    assert.ok(migration, 'no migration has this name');
    assert.ok(
      sql.includes(`DELETE FROM "_prisma_migrations" WHERE "migration_name" = '${name}'`),
      'it must forget the migration, or the rows never come back',
    );
    assert.doesNotMatch(sql, /\b(?:DROP|TRUNCATE|ALTER)\b/iu, 'it takes rows out, never structure');
    // Rows are put aside, not lost: whatever leaves a table has a "rolled_back_" table, and the migration, which the
    // next release runs again, puts it back and removes that table.
    const aside = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS "(rolled_back_\w+)"/gu)].map(
      (match) => match[1],
    );
    assert.ok(aside.length > 0, 'it must keep what it takes out');
    for (const [, source] of sql.matchAll(/DELETE FROM "(?!_prisma_migrations")(\w+)"/gu)) {
      assert.ok(aside.includes(`rolled_back_${source}`), `rows of ${source} would be lost`);
    }
    for (const table of aside) {
      assert.match(migration.sql, new RegExp(`to_regclass\\('"${table}"'\\) IS NOT NULL`, 'u'));
      assert.match(migration.sql, new RegExp(`FROM "${table}"[^]*?DROP TABLE "${table}"`, 'u'));
    }
    for (const value of newValuesWritten(migration)) {
      assert.match(
        sql,
        new RegExp(`::text = '${value}'`, 'u'),
        'compare as text: the value may not exist',
      );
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
