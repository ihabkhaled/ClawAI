// A default permission an administrator removes must stay removed through all three reconcilers:
// the boot service (TS planner) and the two plain-node seed scripts (the .cjs mirror).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { vi } from 'vitest';
import { Permission } from '@claw/shared-types';
import { AppConfig } from '../../../../app/config/app.config';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { USER_DEFAULT_PERMISSIONS } from '../../../../common/constants/rbac.constants';
import { buildRbacDb } from '../../../users/__tests__/support/rbac-harness';
import { type FakeRbacDb } from '../../../users/__tests__/support/fake-rbac-db';
import { PermissionsSeederService } from '../../services/permissions-seeder.service';
import { type SystemRoleReconcileInput } from '../../types/permissions-seeder.types';
import { planSystemRoleReconcile } from '../system-role-reconcile.utility';

const PRISMA_DIR = resolve(__dirname, '../../../../../prisma');
const seeds = createRequire(__filename)(resolve(PRISMA_DIR, 'role-permission-reconcile.cjs')) as {
  planSystemRoleReconcile: typeof planSystemRoleReconcile;
  reconcileRolePermissions: (
    prisma: unknown,
    input: { roleId: string; wanted: readonly string[]; hardReconcile: boolean },
  ) => Promise<{ added: string[]; removed: string[]; finalGrantCount: number }>;
};

const CASES: Array<[string, SystemRoleReconcileInput<string>, string[], string[], string[]]> = [
  [
    'a fresh role gets every default',
    { wanted: ['a', 'b'], granted: [], offered: [], hardReconcile: false },
    ['a', 'b'],
    [],
    ['a', 'b'],
  ],
  [
    'a removed default stays removed',
    { wanted: ['a', 'b'], granted: ['a'], offered: ['a', 'b'], hardReconcile: false },
    [],
    [],
    ['a', 'b'],
  ],
  [
    'a default new in this release is added once, beside a removed one',
    { wanted: ['a', 'b', 'c'], granted: ['a'], offered: ['a', 'b'], hardReconcile: false },
    ['c'],
    [],
    ['a', 'b', 'c'],
  ],
  [
    "an administrator's extra is kept and not recorded as a default",
    { wanted: ['a'], granted: ['a', 'x'], offered: ['a'], hardReconcile: false },
    [],
    [],
    ['a'],
  ],
  [
    'hard reconcile restores the seed exactly',
    { wanted: ['a', 'b'], granted: ['a', 'x'], offered: ['a', 'b'], hardReconcile: true },
    ['b'],
    ['x'],
    ['a', 'b'],
  ],
];

describe('system role reconcile', () => {
  describe.each([
    ['boot reconciler', planSystemRoleReconcile],
    ['seed scripts', seeds.planSystemRoleReconcile],
  ])('%s', (_name, plan) => {
    it.each(CASES)('%s', (_label, input, toAdd, toRemove, offered) => {
      const result = plan(input);
      expect(result.toAdd).toEqual(toAdd);
      expect(result.toRemove).toEqual(toRemove);
      expect(result.offered).toEqual(offered);
      expect(result.offeredChanged).toBe(offered.length !== input.offered.length);
    });
  });

  describe.each([
    [
      'boot reconciler',
      async (db: FakeRbacDb): Promise<void> => {
        await new PermissionsSeederService(db as unknown as PrismaService).reconcile();
      },
    ],
    [
      'seed scripts',
      async (db: FakeRbacDb): Promise<void> => {
        await seeds.reconcileRolePermissions(db, {
          roleId: 'role-user',
          wanted: USER_DEFAULT_PERMISSIONS,
          hardReconcile: false,
        });
      },
    ],
  ])('%s against a database', (_name, run) => {
    beforeEach(() => {
      vi.spyOn(AppConfig, 'get').mockReturnValue({ SEED_RECONCILE_PERMISSIONS: false } as never);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('adds the defaults once, then respects a removal on every later boot', async () => {
      const db = buildRbacDb();

      await run(db);
      expect(db.roleById('role-user').permissions).toContain(Permission.LIVE_USE);
      expect(db.roleById('role-user').offeredPermissions).toContain(Permission.LIVE_USE);

      await db.rolePermission.deleteMany({
        where: { roleId: 'role-user', permission: { in: [Permission.LIVE_USE] } },
      });
      await run(db);
      await run(db);

      expect(db.roleById('role-user').permissions).not.toContain(Permission.LIVE_USE);
      expect(db.locks).toContain('roles:role-user');
    });
  });

  it.each(['seed.cjs', 'seed-permissions.cjs'])(
    '%s reconciles through the shared module and writes no grant itself',
    (file) => {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- two fixed names above
      const source = readFileSync(resolve(PRISMA_DIR, file), 'utf8');
      expect(source).toContain("require('./role-permission-reconcile.cjs')");
      expect(source).toContain('await reconcileRolePermissions(prisma, {');
      expect(source).not.toContain('rolePermission.createMany');
      expect(source).not.toContain('rolePermission.deleteMany');
    },
  );
});
