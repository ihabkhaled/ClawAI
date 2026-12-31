// Rehearses the Deep research storage migrations of auth-service and research-service on a THROWAWAY
// PostgreSQL: build from the earlier real migrations, insert made-up rows, apply the new ones, seed, run the rollback
// SQL, go forward again. It creates and drops only its own databases (prefix below).
//
//   REHEARSAL_PG_URL=postgres://postgres:<pw>@<throwaway-host>:5432 node scripts/qa/deep-research-storage-migrations/rehearse.mjs
//   optional: --old-schema-auth=<file> --old-schema-research=<file> (the schemas before the change) to prove that a
//   client built from them can still read the migrated rows.
//
// Run from the repo root after `npm run prisma:generate` in both services.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = process.cwd();
const SERVER = process.env['REHEARSAL_PG_URL'];
if (!SERVER) {
  throw new Error('Set REHEARSAL_PG_URL to a throwaway PostgreSQL server. Never a shared one.');
}
const PREFIX = 'storage_rehearsal_';
const argument = (name) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const SERVICES = {
  auth: {
    dir: path.join(ROOT, 'apps', 'claw-auth-service'),
    env: 'AUTH_DATABASE_URL',
    firstNew: '20261230100000',
    restore: '20261230100200_restore_deep_research_wallet_billing',
    newNames: [
      'deep_research_admission_lines',
      'deep_research_budget_extensions',
      'deep_research_start_allowed',
      'deep_research_retention_days',
      'accepted_ceiling_micro_usd',
      'cancel_terms_version',
      'price_policy_version',
      'keep_micro_usd',
      'DeepResearchExtensionState',
    ],
  },
  research: {
    dir: path.join(ROOT, 'apps', 'claw-research-service'),
    env: 'RESEARCH_DATABASE_URL',
    firstNew: '20261230110000',
    restore: '20261230110200_restore_deep_research_pause_statuses',
    newNames: [
      'research_job_charges',
      'heldMicroUsd',
      'finalizationReserveMicroUsd',
      'pricePolicyVersion',
      'pauseRevision',
      'decisionDeadlineAt',
      'reportRetentionDays',
      'ResearchChargeStatus',
      'ResearchJobRemoval',
      'ResearchBudgetChoice',
      'secondMaxCostMicroUsd',
      'research_jobs_stage_createdAt_idx',
      'research_jobs_settledAt_finishedAt_idx',
      'research_jobs_finishedAt_idx',
      'PAUSED_BUDGET',
    ],
  },
};

let checks = 0;
const ok = (label) => {
  checks += 1;
  console.log(`  ok ${label}`);
};

const requireFrom = (service) => createRequire(path.join(service.dir, 'package.json'));

async function connect(service, database) {
  const { Client } = requireFrom(service)('pg');
  const client = new Client({ connectionString: `${SERVER}/${database}` });
  await client.connect();
  return client;
}

async function recreateDatabase(service, database, drop = false) {
  const client = await connect(service, 'postgres');
  await client.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  if (!drop) {
    await client.query(`CREATE DATABASE "${database}"`);
  }
  await client.end();
}

function prisma(service, database, args) {
  const cli = requireFrom(service).resolve('@prisma/prisma7/build/prisma7.js');
  return execFileSync(process.execPath, [cli, ...args], {
    cwd: service.dir,
    env: { ...process.env, [service.env]: `${SERVER}/${database}` },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** A copy of the service's schema holding only the migrations that existed before this change. */
function previousMigrations(service) {
  const target = path.join(service.dir, '.rehearsal', 'prisma');
  rmSync(path.dirname(target), { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  cpSync(path.join(service.dir, 'prisma'), target, {
    recursive: true,
    filter: (source) => {
      const name = path.basename(source);
      return !(
        path.basename(path.dirname(source)) === 'migrations' &&
        name >= service.firstNew &&
        /^\d/.test(name)
      );
    },
  });
  return path.join(target, 'schema.prisma');
}

const DUMMY = {
  integer: () => 0,
  bigint: () => 0,
  numeric: () => 0,
  boolean: () => false,
  jsonb: () => '{}',
  ARRAY: () => '{}',
  'timestamp without time zone': () => new Date(),
};

/** Inserts a made-up row: the given values, and a dummy for every other required column. */
async function insert(client, table, values) {
  const { rows } = await client.query(
    `SELECT column_name, data_type, udt_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 AND is_nullable = 'NO' AND column_default IS NULL`,
    [table],
  );
  const row = { ...values };
  for (const column of rows) {
    if (row[column.column_name] !== undefined) {
      continue;
    }
    if (column.data_type === 'USER-DEFINED') {
      const range = await client.query(
        `SELECT (enum_range(NULL::"${column.udt_name}"))[1]::text AS first`,
      );
      row[column.column_name] = range.rows[0].first;
      continue;
    }
    row[column.column_name] = (DUMMY[column.data_type] ?? (() => `x-${randomUUID()}`))();
  }
  const names = Object.keys(row);
  await client.query(
    `INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(row),
  );
}

const snapshot = async (client, table) =>
  (await client.query(`SELECT to_jsonb(t) AS row FROM "${table}" t ORDER BY id`)).rows.map(
    (r) => r.row,
  );

/** Every column an old row had is unchanged, and every new one holds its declared empty value. */
function assertUntouched(before, after, table, defaults = {}) {
  assert.equal(after.length, before.length, `${table}: row count`);
  before.forEach((old, index) => {
    for (const [column, value] of Object.entries(after[index])) {
      const expected = column in old ? old[column] : (defaults[column] ?? null);
      assert.deepEqual(value, expected, `${table}.${column} changed`);
    }
  });
  ok(`${table}: ${before.length} old rows unchanged, new columns empty`);
}

async function refuses(client, sql, label) {
  await assert.rejects(client.query(sql), label);
  ok(label);
}

const count = async (client, sql) => Number((await client.query(sql)).rows[0].count);

function assertNoDrift(service, database) {
  const out = prisma(service, database, [
    'migrate',
    'diff',
    '--from-config-datasource',
    '--to-schema',
    'prisma/schema.prisma',
    '--script',
  ]);
  const hits = service.newNames.filter((name) => out.includes(name));
  assert.deepEqual(hits, [], `schema and migrations disagree:\n${out}`);
  ok('schema.prisma and the migrations agree on every new object');
}

/** A client built from the schema BEFORE the change, as the previous image has. */
async function oldClientReads(service, database, schemaFile, models) {
  if (!schemaFile) {
    console.log('  SKIPPED old-client read: no --old-schema file given');
    return;
  }
  const workspace = path.join(service.dir, '.rehearsal', 'old');
  mkdirSync(path.join(workspace, 'prisma'), { recursive: true });
  writeFileSync(
    path.join(workspace, 'prisma', 'schema.prisma'),
    readFileSync(path.resolve(schemaFile)),
  );
  prisma(service, database, [
    'generate',
    '--schema',
    path.join(workspace, 'prisma', 'schema.prisma'),
  ]);
  const require = requireFrom(service);
  const { PrismaClient } = require(path.join(workspace, 'src', 'generated', 'prisma'));
  const { PrismaPg } = require('@prisma/adapter-pg');
  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString: `${SERVER}/${database}` }),
  });
  try {
    for (const [model, where] of models) {
      const rows = await client[model].findMany(where ? { where } : {});
      ok(`previous client reads ${rows.length} ${model} rows`);
    }
  } finally {
    await client.$disconnect();
  }
}

async function seedAuth(client) {
  await insert(client, 'users', { id: 'u1' });
  const existing = new Set((await client.query('SELECT slug FROM plans')).rows.map((r) => r.slug));
  const plans = [
    ['free', null, true],
    ['starter', 3, false],
    ['plus', 5, false],
    ['unlimited', null, false],
    ['acme-custom', 0, false],
    ['constructor', 7, false],
  ];
  for (const [slug, jobs, isDefault] of plans) {
    if (existing.has(slug)) {
      await client.query(
        'UPDATE plans SET deep_research_jobs_per_month = $2, is_default = $3 WHERE slug = $1',
        [slug, jobs, isDefault],
      );
      continue;
    }
    await insert(client, 'plans', {
      id: `p-${slug}`,
      slug,
      name: slug,
      deep_research_jobs_per_month: jobs,
      is_default: isDefault,
      updated_at: new Date(),
    });
  }
  for (const billing of ['INCLUDED', 'PAID', 'EXEMPT']) {
    for (const state of ['QUOTED', 'PENDING', 'ACTIVE', 'CONSUMED', 'RELEASED']) {
      for (const refunded of [null, 0]) {
        const id = `${billing}-${state}-${refunded === null ? 'open' : 'done'}`;
        await insert(client, 'deep_research_admissions', {
          id,
          user_id: 'u1',
          request_id: id,
          billing,
          state,
          period_key: '2026-12',
          refunded_micro_usd: refunded,
        });
      }
    }
  }
}

async function runSeeder(client, database) {
  const service = SERVICES.auth;
  const require = requireFrom(service);
  const { PrismaClient } = require(path.join(service.dir, 'src', 'generated', 'prisma'));
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { runVersionedSeeder } = require(path.join(service.dir, 'prisma', 'seed-runner.cjs'));
  const seeder = require(
    path.join(service.dir, 'prisma', 'seeders', 'plan-deep-research-access.seeder.cjs'),
  );
  // What an administrator typed before the seeder ran: a switch turned off, and "never expires".
  await client.query("UPDATE plans SET deep_research_start_allowed = false WHERE slug = 'starter'");
  await client.query("UPDATE plans SET deep_research_retention_days = 0 WHERE slug = 'plus'");
  const retention = 'SELECT id, deep_research_retention_days AS days FROM plans ORDER BY id';
  const typed = (await client.query(retention)).rows;
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: `${SERVER}/${database}` }),
  });
  try {
    assert.equal((await runVersionedSeeder(db, seeder)).applied, true);
    assert.equal((await runVersionedSeeder(db, seeder)).applied, false);
    assert.deepEqual(await seeder.run(db), { switches: 0, switchedOff: [] });
    ok('seeder applied once, and a second run of its body changes nothing');
  } finally {
    await db.$disconnect();
  }
  const { rows } = await client.query(
    'SELECT slug, deep_research_start_allowed AS allowed FROM plans',
  );
  const bySlug = Object.fromEntries(rows.map((r) => [r.slug, r.allowed]));
  assert.equal(bySlug['starter'], false);
  assert.equal(bySlug['plus'], true);
  assert.equal(bySlug['free'], false);
  assert.equal(bySlug['unlimited'], true);
  assert.equal(bySlug['acme-custom'], false);
  assert.equal(bySlug['constructor'], true);
  assert.deepEqual((await client.query(retention)).rows, typed);
  ok('an edited switch survives, custom plans follow their monthly count, retention is left alone');
}

async function constraintsAuth(client) {
  await refuses(
    client,
    "UPDATE plans SET deep_research_retention_days = -1 WHERE slug = 'free'",
    'negative retention is refused',
  );
  await refuses(
    client,
    "UPDATE deep_research_admissions SET gross_margin_bps = 10000 WHERE id = 'PAID-ACTIVE-open'",
    'a margin of 100% is refused',
  );
  await refuses(
    client,
    "UPDATE deep_research_admissions SET keep_micro_usd = -1 WHERE id = 'PAID-ACTIVE-open'",
    'a negative kept amount is refused',
  );
  const line = {
    admission_id: 'PAID-ACTIVE-open',
    line_key: 'SEARCH',
    price_micro_usd: 10,
    planned_units: 1,
  };
  await assert.rejects(
    insert(client, 'deep_research_admission_lines', { id: 'l0', ...line, used_cost_micro_usd: -1 }),
  );
  await insert(client, 'deep_research_admission_lines', { id: 'l1', ...line });
  await assert.rejects(insert(client, 'deep_research_admission_lines', { id: 'l2', ...line }));
  await insert(client, 'deep_research_admission_lines', { id: 'l3', ...line, attempt: 1 });
  ok('one line per admission, attempt and key');
  const extension = {
    admission_id: 'PAID-ACTIVE-open',
    sequence: 1,
    approval_key: 'k',
    add_micro_usd: 5,
    expected_total_micro_usd: 15,
    credit_request_id: 'c1',
  };
  await insert(client, 'deep_research_budget_extensions', { id: 'e1', ...extension });
  await assert.rejects(
    insert(client, 'deep_research_budget_extensions', {
      id: 'e2',
      ...extension,
      sequence: 2,
      credit_request_id: 'c2',
    }),
    'approval key',
  );
  await assert.rejects(
    insert(client, 'deep_research_budget_extensions', {
      id: 'e3',
      ...extension,
      approval_key: 'k2',
      credit_request_id: 'c3',
    }),
    'sequence',
  );
  await assert.rejects(
    insert(client, 'deep_research_budget_extensions', { id: 'e4', ...extension, attempt: 1 }),
    'credit request id',
  );
  await assert.rejects(
    insert(client, 'deep_research_budget_extensions', {
      id: 'e5',
      ...extension,
      sequence: 2,
      approval_key: 'k5',
      credit_request_id: 'c5',
      add_micro_usd: 0,
    }),
    'zero amount',
  );
  ok(
    'an extension is unique by approval, by number and by credit request, and adds more than zero',
  );
  await client.query("DELETE FROM deep_research_admissions WHERE id = 'PAID-ACTIVE-open'");
  assert.equal(await count(client, 'SELECT count(*) FROM deep_research_admission_lines'), 0);
  assert.equal(await count(client, 'SELECT count(*) FROM deep_research_budget_extensions'), 0);
  ok('lines and extensions go with their admission');
}

async function rollbackAuth(client, database) {
  const service = SERVICES.auth;
  const file = readFileSync(
    path.join(ROOT, 'scripts', 'rollback', `${service.restore}.sql`),
    'utf8',
  );
  const rows = [
    ['w-consumed', 'CONSUMED', 0],
    ['w-released', 'RELEASED', 7],
    ['w-owed', 'RELEASED', null],
    ['w-open', 'ACTIVE', null],
  ];
  for (const [id, state, refunded] of rows) {
    await insert(client, 'deep_research_admissions', {
      id,
      user_id: 'u1',
      request_id: id,
      billing: 'WALLET',
      state,
      period_key: '2026-12',
      refunded_micro_usd: refunded,
    });
  }
  await client.query(file);
  await client.query(file);
  const wallet = (
    await client.query(
      "SELECT id FROM deep_research_admissions WHERE billing::text = 'WALLET' ORDER BY id",
    )
  ).rows.map((r) => r.id);
  assert.deepEqual(wallet, ['w-open', 'w-owed']);
  assert.equal(await count(client, 'SELECT count(*) FROM rolled_back_deep_research_admissions'), 2);
  ok('rollback (twice): finished rows set aside as EXEMPT, open and owed rows keep WALLET');
  await oldClientReads(service, database, argument('old-schema-auth'), [
    ['deepResearchAdmission', { billing: { in: ['INCLUDED', 'PAID', 'EXEMPT'] } }],
    ['plan'],
  ]);
  prisma(service, database, ['migrate', 'deploy']);
  assert.equal(
    await count(
      client,
      "SELECT count(*) FROM deep_research_admissions WHERE billing::text = 'WALLET'",
    ),
    4,
  );
  assert.equal(
    await count(
      client,
      "SELECT count(*) FROM information_schema.tables WHERE table_name LIKE 'rolled_back_%'",
    ),
    0,
  );
  ok('going forward again puts the values back and drops the set-aside table');
}

async function auth() {
  const service = SERVICES.auth;
  const database = `${PREFIX}auth`;
  console.log('auth-service');
  await recreateDatabase(service, database);
  prisma(service, database, ['migrate', 'deploy', '--schema', previousMigrations(service)]);
  ok('database built from the earlier real migrations');
  const client = await connect(service, database);
  await client.query(
    readFileSync(path.join(ROOT, 'scripts', 'rollback', `${service.restore}.sql`), 'utf8'),
  );
  await client.query('DROP TABLE rolled_back_deep_research_admissions');
  ok('rollback file is harmless when the migrations never ran');
  await seedAuth(client);
  const tables = ['plans', 'deep_research_admissions', 'users'];
  const before = {};
  for (const table of tables) {
    before[table] = await snapshot(client, table);
  }
  prisma(service, database, ['migrate', 'deploy']);
  ok('new migrations applied');
  for (const table of tables) {
    assertUntouched(before[table], await snapshot(client, table), table);
  }
  assertNoDrift(service, database);
  await oldClientReads(service, database, argument('old-schema-auth'), [
    ['plan'],
    ['deepResearchAdmission'],
  ]);
  await runSeeder(client, database);
  await constraintsAuth(client);
  await rollbackAuth(client, database);
  await client.end();
  await recreateDatabase(service, database, true);
}

const OLD_STATUSES = [
  'QUEUED',
  'RUNNING',
  'WRITING',
  'COMPLETED',
  'COMPLETED_PARTIAL',
  'CANCELLED',
  'FAILED',
];
const JOB_DEFAULTS = {
  heldMicroUsd: 0,
  finalizationReserveMicroUsd: 0,
  pauseRevision: 0,
  reportRevision: 0,
};

const job = (id, status, extra = {}) => ({
  id,
  userId: 'u1',
  runId: `run-${id}`,
  status,
  planState: '{}',
  expiresAt: new Date(),
  updatedAt: new Date(),
  ...extra,
});

async function constraintsResearch(client) {
  await refuses(
    client,
    `UPDATE research_jobs SET "heldMicroUsd" = -1 WHERE id = 'j-QUEUED'`,
    'a negative hold is refused',
  );
  const charge = { jobId: 'j-QUEUED', operationId: 'op1', maxMicroUsd: 5 };
  await insert(client, 'research_job_charges', { id: 'c1', ...charge });
  await assert.rejects(insert(client, 'research_job_charges', { id: 'c2', ...charge }));
  await assert.rejects(
    insert(client, 'research_job_charges', {
      id: 'c3',
      ...charge,
      operationId: 'op3',
      maxMicroUsd: -1,
    }),
  );
  const { rows } = await client.query(
    `SELECT status::text, "lineKey", "cancelEpoch" FROM research_job_charges`,
  );
  assert.deepEqual(rows, [{ status: 'HELD', lineKey: null, cancelEpoch: 0 }]);
  ok('one charge per job and operation; it starts HELD and may have no line');
  await refuses(
    client,
    `DELETE FROM research_jobs WHERE id = 'j-QUEUED'`,
    'a job is never deleted from under its charges',
  );
  await client.query(`DELETE FROM research_job_charges WHERE "jobId" = 'j-QUEUED'`);
  await client.query(`DELETE FROM research_jobs WHERE id = 'j-QUEUED'`);
}

async function rollbackResearch(client, database) {
  const service = SERVICES.research;
  const file = readFileSync(
    path.join(ROOT, 'scripts', 'rollback', `${service.restore}.sql`),
    'utf8',
  );
  const paused = ['PAUSED_BUDGET', 'EXTENDING', 'PAUSED_OWNER', 'WAITING_REMOTE'];
  for (const status of paused) {
    await insert(
      client,
      'research_jobs',
      job(`n-${status}`, status, {
        leaseToken: `t-${status}`,
        leaseUntil: new Date('2026-12-30T10:00:00Z'),
      }),
    );
  }
  const read = async () =>
    (
      await client.query(
        `SELECT id, status::text, "leaseToken", "leaseUntil"::text FROM research_jobs WHERE id LIKE 'n-%' ORDER BY id`,
      )
    ).rows;
  const original = await read();
  await client.query(file);
  await client.query(file);
  const hidden = await read();
  assert.ok(
    hidden.every(
      (r) =>
        r.status === 'QUEUED' && r.leaseToken === 'rolled-back' && r.leaseUntil.startsWith('9999'),
    ),
  );
  assert.equal(await count(client, 'SELECT count(*) FROM rolled_back_research_jobs'), 4);
  ok('rollback (twice): paused jobs wait as QUEUED under a lease nobody can take');
  await oldClientReads(service, database, argument('old-schema-research'), [['researchJob']]);
  // The owner cancels one while the older image runs: going forward must not undo that.
  await client.query(
    `UPDATE research_jobs SET status = 'CANCELLED', "leaseToken" = NULL WHERE id = 'n-PAUSED_OWNER'`,
  );
  prisma(service, database, ['migrate', 'deploy']);
  const restored = await read();
  for (const [index, row] of restored.entries()) {
    if (row.id === 'n-PAUSED_OWNER') {
      assert.equal(row.status, 'CANCELLED');
    } else {
      assert.deepEqual(row, original[index]);
    }
  }
  assert.equal(
    await count(
      client,
      "SELECT count(*) FROM information_schema.tables WHERE table_name LIKE 'rolled_back_%'",
    ),
    0,
  );
  ok('going forward again restores the states, and keeps a job that was changed meanwhile');
}

async function research() {
  const service = SERVICES.research;
  const database = `${PREFIX}research`;
  console.log('research-service');
  await recreateDatabase(service, database);
  prisma(service, database, ['migrate', 'deploy', '--schema', previousMigrations(service)]);
  ok('database built from the earlier real migrations');
  const client = await connect(service, database);
  await client.query(
    readFileSync(path.join(ROOT, 'scripts', 'rollback', `${service.restore}.sql`), 'utf8'),
  );
  await client.query('DROP TABLE rolled_back_research_jobs');
  ok('rollback file is harmless when the migrations never ran');
  for (const status of OLD_STATUSES) {
    await insert(
      client,
      'research_jobs',
      job(`j-${status}`, status, {
        costMicroUsd: 42,
        leaseToken: status === 'RUNNING' ? 'live' : null,
      }),
    );
  }
  const before = await snapshot(client, 'research_jobs');
  prisma(service, database, ['migrate', 'deploy']);
  ok('new migrations applied');
  assertUntouched(before, await snapshot(client, 'research_jobs'), 'research_jobs', JOB_DEFAULTS);
  assertNoDrift(service, database);
  await oldClientReads(service, database, argument('old-schema-research'), [['researchJob']]);
  await constraintsResearch(client);
  await rollbackResearch(client, database);
  await client.end();
  await recreateDatabase(service, database, true);
}

try {
  await auth();
  await research();
  console.log(`\nPASSED: ${checks} checks`);
} finally {
  for (const service of Object.values(SERVICES)) {
    rmSync(path.join(service.dir, '.rehearsal'), { recursive: true, force: true });
  }
}
