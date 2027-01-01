import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  baselineOf,
  classifyDatabase,
  DatabaseState,
  databaseUrlVariable,
  RefusedDatabaseError,
} from '../prisma/migrate-service.mjs';

const LAST = '20261231000000_last';
const WAY_OUT =
  /Start release v1\.367\.4 once on this database.*docs\/11-runbooks\/runbook-old-prisma-7-database\.md/u;
const row = (name, { finished = true, rolledBack = false } = {}) => ({
  name,
  finished,
  rolledBack,
});

/** A database made by the last Prisma 7 release, unless a test says otherwise. */
const classify = (facts) =>
  classifyDatabase({
    signed: false,
    mayCreateSchema: true,
    role: 'claw',
    database: 'claw_x',
    prisma7Ledger: [row('20260101000000_init'), row(LAST)],
    otherTables: 3,
    prisma7Migrations: ['20260101000000_init', LAST],
    ...facts,
  });

const refuses = (facts, message) =>
  assert.throws(
    () => classify(facts),
    (error) => error instanceof RefusedDatabaseError && message.test(error.message),
  );

test('databaseUrlVariable reads the one variable the config connects with', () => {
  assert.equal(
    databaseUrlVariable("db: { connection: process.env['FILES_DATABASE_URL'] ?? '' },"),
    'FILES_DATABASE_URL',
  );
  assert.throws(() => databaseUrlVariable("process.env['DATABASE_URL']"), /names no/u);
  assert.throws(() => databaseUrlVariable('connection: url'), /names no/u);
});

test('baselineOf wants exactly one baseline', () => {
  assert.equal(baselineOf(['refs', '1_baseline', '2_next']), '1_baseline');
  assert.throws(() => baselineOf(['2_next']), /found 0/u);
  assert.throws(() => baselineOf(['1_baseline', '2_baseline']), /found 2/u);
});

test('a signed database is Prisma 8, whatever else it holds', () => {
  assert.equal(
    classify({ signed: true, mayCreateSchema: false, prisma7Ledger: null }),
    DatabaseState.PRISMA_8,
  );
});

test('no ledger and no table is an empty database', () => {
  assert.equal(classify({ prisma7Ledger: null, otherTables: 0 }), DatabaseState.EMPTY);
});

test('a finished Prisma 7 ledger is ready to be signed', () => {
  assert.equal(classify({}), DatabaseState.PRISMA_7);
});

test('a migration Prisma 7 rolled back does not block the upgrade', () => {
  const prisma7Ledger = [
    row('20260101000000_init', { finished: false, rolledBack: true }),
    row('20260101000000_init'),
    row(LAST),
  ];
  assert.equal(classify({ prisma7Ledger }), DatabaseState.PRISMA_7);
});

test('a role that may not create a schema is refused, with the grant to run', () => {
  refuses({ mayCreateSchema: false }, /GRANT CREATE ON DATABASE "claw_x" TO "claw";/u);
});

test('tables without a ledger are refused', () => {
  refuses({ prisma7Ledger: null, otherTables: 2 }, /2 table\(s\) but no Prisma ledger/u);
});

test('an unfinished migration is refused by name', () => {
  refuses(
    { prisma7Ledger: [row(LAST), row('20261231999999_broken', { finished: false })] },
    /20261231999999_broken never finished/u,
  );
  refuses(
    { prisma7Ledger: [row('20261231999999_broken', { finished: false })] },
    /mark it rolled back with release v1\.367\.4.*section 9 of docs\/11-runbooks\/runbook-old-prisma-7-database\.md/u,
  );
});

test('a database older than the last Prisma 7 release is refused', () => {
  refuses({ prisma7Ledger: [row('20260101000000_init')] }, /first 20261231000000_last/u);
  refuses({ prisma7Ledger: [] }, /2 migration/u);
  refuses({ prisma7Ledger: [] }, WAY_OUT);
  refuses(
    {
      prisma7Ledger: [row('20260101000000_init'), row(LAST, { finished: false, rolledBack: true })],
    },
    /1 migration/u,
  );
});
