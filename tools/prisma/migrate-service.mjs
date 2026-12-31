#!/usr/bin/env node
// Brings the current service's database up to date with Prisma 8. Every entrypoint, `npm run migrate`
// and tools/release/migrate-all.mjs run this one file, from the service folder (or /app in an image).
//
//   database made by Prisma 8, or empty   `prisma db migrate`
//   database made by Prisma 7             once: check the Prisma 7 ledger is complete, sign the baseline
//                                         (`prisma db sign` compares the real schema and changes no table),
//                                         then `prisma db migrate`
//   anything else                         stop. Nothing is guessed and nothing is changed.
//
// One advisory lock covers the whole run, so replicas that start together wait for each other.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// invariant(wire): any fixed number, the same in every release, or two releases would not exclude each other.
const LOCK_KEY = 738_008_001;
const ORM_CLI = fileURLToPath(new URL('orm-cli.mjs', import.meta.url));
const RUNBOOK = 'docs/11-runbooks/runbook-prisma-8-migration.md';
// The Prisma 7 release whose migrations prisma/adoption.json lists: the way forward for a database that lacks one.
const LAST_PRISMA_7_RELEASE = 'v1.367.4';
const OLD_DATABASE_RUNBOOK = 'docs/11-runbooks/runbook-old-prisma-7-database.md';
const OLD_DATABASE_WAY_OUT = `Start release ${LAST_PRISMA_7_RELEASE} once on this database, then upgrade. See ${OLD_DATABASE_RUNBOOK}`;
// Prisma 7 itself refuses to go on after a failed migration (P3009), so starting the old release is not enough.
const FAILED_MIGRATION_WAY_OUT = `Remove its cause and mark it rolled back with release ${LAST_PRISMA_7_RELEASE}, start that release once on this database, then upgrade. See section 9 of ${OLD_DATABASE_RUNBOOK}`;

/** A database this file refuses to touch. Trying again cannot help, so the entrypoint stops at once. */
export class RefusedDatabaseError extends Error {}
// invariant(wire): the entrypoints read this exit code as "do not retry".
const REFUSED_EXIT_CODE = 2;

export const DatabaseState = { EMPTY: 'empty', PRISMA_7: 'prisma-7', PRISMA_8: 'prisma-8' };

/** The variable prisma.config.ts reads the connection from: the one place that names it. */
export function databaseUrlVariable(configSource) {
  const name = /process\.env\['(\w+_DATABASE_URL)'\]/.exec(configSource)?.[1];
  if (name === undefined) throw new Error('prisma.config.ts names no *_DATABASE_URL variable');
  return name;
}

/** The first migration of a service: the schema the last Prisma 7 release left behind. */
export function baselineOf(migrationNames) {
  const baselines = migrationNames.filter((name) => name.endsWith('_baseline'));
  if (baselines.length !== 1) {
    throw new Error(`expected one *_baseline migration, found ${String(baselines.length)}`);
  }
  return baselines[0];
}

/** Which of the three known starting points the database is. Throws on every other one. */
export function classifyDatabase({
  signed,
  mayCreateSchema,
  role,
  database,
  prisma7Ledger,
  otherTables,
  prisma7Migrations,
}) {
  if (signed) return DatabaseState.PRISMA_8;
  if (!mayCreateSchema) {
    throw new RefusedDatabaseError(
      `Prisma 8 keeps its records in a schema of its own and the role "${role}" may not create one. Run once as the database owner: GRANT CREATE ON DATABASE "${database}" TO "${role}";`,
    );
  }
  if (prisma7Ledger === null) {
    if (otherTables === 0) return DatabaseState.EMPTY;
    throw new RefusedDatabaseError(
      `the database has ${String(otherTables)} table(s) but no Prisma ledger, so its state is unknown. See ${RUNBOOK}`,
    );
  }
  const unfinished = prisma7Ledger.filter((row) => !row.finished && !row.rolledBack);
  if (unfinished.length > 0) {
    throw new RefusedDatabaseError(
      `Prisma 7 migration ${unfinished[0].name} never finished. ${FAILED_MIGRATION_WAY_OUT}`,
    );
  }
  // Every one, not only the last: a rollback script of a Prisma 7 release removes its own row so that the next
  // release puts the rows it set aside back, and Prisma 8 would never do that.
  const finished = new Set(prisma7Ledger.filter((row) => row.finished).map((row) => row.name));
  const missing = prisma7Migrations.filter((name) => !finished.has(name));
  if (missing.length > 0) {
    throw new RefusedDatabaseError(
      `the database is older than the last Prisma 7 release: ${String(missing.length)} migration(s) are not applied, first ${missing[0]}. ${OLD_DATABASE_WAY_OUT}`,
    );
  }
  return DatabaseState.PRISMA_7;
}

async function readDatabase(client) {
  const { rows } = await client.query(
    `SELECT to_regclass('prisma.signatures') IS NOT NULL AS signatures,
            to_regclass('public._prisma_migrations') IS NOT NULL AS ledger,
            has_database_privilege(current_database(), 'CREATE') AS "mayCreateSchema",
            current_user AS role, current_database() AS database,
            (SELECT count(*)::int FROM pg_tables
              WHERE schemaname = 'public' AND tablename <> '_prisma_migrations') AS "otherTables"`,
  );
  const { signatures, ledger, ...facts } = rows[0];
  const signed =
    signatures &&
    (await client.query("SELECT 1 FROM prisma.signatures WHERE space = 'app'")).rowCount > 0;
  const prisma7Ledger = ledger
    ? (
        await client.query(
          `SELECT migration_name AS name, finished_at IS NOT NULL AS finished,
                  rolled_back_at IS NOT NULL AS "rolledBack" FROM public._prisma_migrations`,
        )
      ).rows
    : null;
  return { ...facts, signed, prisma7Ledger };
}

function runPrisma(cwd, args) {
  console.warn(`[migrate] prisma ${args.join(' ')}`);
  // `--no-advance-ref`: the ref files belong to the repository, not to a deployment.
  const { status, error } = spawnSync(process.execPath, [ORM_CLI, ...args, '--no-advance-ref'], {
    cwd,
    stdio: 'inherit',
  });
  if (error) throw error;
  if (status !== 0) throw new Error(`prisma ${args.join(' ')} exited ${String(status)}`);
}

async function appliedMigrations(client) {
  const { rows } = await client.query("SELECT to_regclass('prisma.ledger') IS NOT NULL AS there");
  if (!rows[0].there) return [];
  const applied = await client.query(
    "SELECT migration_name AS name FROM prisma.ledger WHERE space = 'app' ORDER BY id",
  );
  return applied.rows.map((row) => row.name);
}

export async function migrateService(cwd = process.cwd(), env = process.env) {
  const requireFromService = createRequire(join(cwd, 'package.json'));
  const variable = databaseUrlVariable(readFileSync(join(cwd, 'prisma.config.ts'), 'utf8'));
  const connectionString = env[variable];
  if (!connectionString) throw new Error(`${variable} is not set`);
  const { prisma7Migrations } = JSON.parse(readFileSync(join(cwd, 'prisma/adoption.json'), 'utf8'));
  const baseline = baselineOf(readdirSync(join(cwd, 'prisma/migrations/app')));

  const { Client } = requireFromService('pg');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    const state = classifyDatabase({ ...(await readDatabase(client)), prisma7Migrations });
    console.warn(`[migrate] database state: ${state}`);
    if (state === DatabaseState.PRISMA_7) runPrisma(cwd, ['db', 'sign', baseline]);
    const before = new Set(await appliedMigrations(client));
    runPrisma(cwd, ['db', 'migrate']);
    for (const name of await appliedMigrations(client)) {
      // scripts/deploy-prod.sh reads this line to say which migrations a failed deployment left behind.
      if (!before.has(name)) console.warn(`[migrate] applied ${name}`);
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    await migrateService();
  } catch (error) {
    // The message only: a driver error object can carry the connection string.
    console.error(`[migrate] FAILED: ${error instanceof Error ? error.message : 'unknown error'}`);
    process.exitCode = error instanceof RefusedDatabaseError ? REFUSED_EXIT_CODE : 1;
  }
}
