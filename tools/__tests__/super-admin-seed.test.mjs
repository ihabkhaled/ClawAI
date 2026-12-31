import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const require = createRequire(import.meta.url);
const {
  reconcileExistingSuperAdmin,
} = require('../../apps/claw-auth-service/prisma/seed-super-admin.cjs');

/**
 * The seed client's User collection: `where(x)` then `first()` or `updateFirst(data)`.
 * `byEmail` is the configured account, `superAdmin` the account already flagged.
 */
function fakeDb({ byEmail = null, superAdmin = null, updates = [] }) {
  const User = {
    where: (filter) => ({
      first: async () => ('email' in filter ? byEmail : superAdmin),
      updateFirst: async (data) => updates.push({ where: filter, data }),
    }),
  };
  return { orm: { public: { User } } };
}

test('production seed promotes the configured existing administrator', async () => {
  const updates = [];
  const db = fakeDb({ byEmail: { id: 'configured-admin', emailVerifiedAt: null }, updates });

  const handled = await reconcileExistingSuperAdmin({
    db,
    adminEmail: 'owner@example.com',
    adminRoleId: 'admin-role',
    verifiedAt: new Date('2026-08-13T00:00:00.000Z'),
  });

  assert.equal(handled, true);
  assert.deepEqual(updates, [
    {
      where: { id: 'configured-admin' },
      data: {
        role: 'ADMIN',
        roleId: 'admin-role',
        status: 'ACTIVE',
        isSuperAdmin: true,
        firstName: 'Claw',
        lastName: 'Administrator',
        emailVerifiedAt: new Date('2026-08-13T00:00:00.000Z'),
      },
    },
  ]);
});

test('production seed preserves an existing immutable super administrator', async () => {
  const updates = [];
  const db = fakeDb({ superAdmin: { id: 'existing-super-admin' }, updates });

  const handled = await reconcileExistingSuperAdmin({
    db,
    adminEmail: 'replacement@example.com',
    adminRoleId: 'admin-role',
    verifiedAt: new Date('2026-08-13T00:00:00.000Z'),
  });

  assert.equal(handled, true);
  assert.deepEqual(updates, []);
});

test('production seed reports that a new administrator must be created', async () => {
  const db = fakeDb({});

  const handled = await reconcileExistingSuperAdmin({
    db,
    adminEmail: 'first-admin@example.com',
    adminRoleId: 'admin-role',
    verifiedAt: new Date('2026-08-13T00:00:00.000Z'),
  });

  assert.equal(handled, false);
});

test('the database itself allows only one super administrator', async () => {
  const migrations = path.join(
    repositoryRoot,
    'apps',
    'claw-auth-service',
    'prisma',
    'migrations',
    'app',
  );
  const baseline = (await readdir(migrations)).find((name) => name.endsWith('_baseline'));
  const operations = JSON.parse(
    await readFile(path.join(migrations, baseline, 'ops.json'), 'utf8'),
  );
  const sql = operations.flatMap((operation) => operation.execute.map((step) => step.sql));

  assert.ok(
    sql.some((statement) =>
      /CREATE UNIQUE INDEX "?users_single_super_admin_idx"? ON "?users"?/u.test(statement),
    ),
  );
});
