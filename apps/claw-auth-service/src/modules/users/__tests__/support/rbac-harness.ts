// The real users and roles services and repositories over the in-memory database. Only the edges
// (broker, Redis revocation cache, plans, mail) are recorders.
import { type Mock, vi } from 'vitest';
import { Permission } from '@claw/shared-types';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { RolesRepository } from '../../../roles/repositories/roles.repository';
import { RbacAuditService } from '../../../roles/services/rbac-audit.service';
import { RolesService } from '../../../roles/services/roles.service';
import { UserRoleRepository } from '../../repositories/user-role.repository';
import { UsersRepository } from '../../repositories/users.repository';
import { UsersService } from '../../services/users.service';
import {
  FakeRbacDb,
  type FakeRole,
  type FakeSession,
  type FakeUser,
  NULL_USER_COLUMNS,
} from './fake-rbac-db';

export const SUPER_ID = 'super-1';
export const ADMIN_ID = 'admin-1';
export const DEMOTED_ID = 'admin-2';
export const MEMBER_ID = 'member-1';

const role = (
  id: string,
  slug: string,
  permissions: Permission[],
  extra: Partial<FakeRole> = {},
): FakeRole => ({
  id,
  slug,
  name: slug,
  description: null,
  isSystem: false,
  isAssignable: true,
  offeredPermissions: [],
  permissions,
  ...extra,
});

const user = (id: string, enumRole: string, roleId: string, isSuperAdmin = false): FakeUser => ({
  ...NULL_USER_COLUMNS,
  id,
  email: `${id}@example.com`,
  username: id,
  role: enumRole,
  roleId,
  isSuperAdmin,
  status: 'ACTIVE',
});

export function buildRbacDb(): FakeRbacDb {
  const session = (id: string, userId: string): FakeSession => ({
    id,
    userId,
    revokedAt: null,
    terminationReason: null,
    terminatedByUserId: null,
  });
  return new FakeRbacDb({
    roles: [
      role(
        'role-admin',
        'ADMIN',
        [Permission.ADMIN_USERS_MANAGE, Permission.ADMIN_PERMISSIONS_MANAGE],
        { isSystem: true },
      ),
      role('role-user', 'USER', [Permission.CHAT_USE, Permission.BILLING_CREDIT_TOPUP], {
        isSystem: true,
      }),
      role('role-writer', 'WRITER', [Permission.CHAT_USE]),
      role('role-support', 'SUPPORT', [Permission.ADMIN_USAGE_VIEW]),
      role('role-plugins', 'PLUGIN_OPS', [Permission.PLUGINS_ADMIN]),
      role('role-retired', 'RETIRED', [], { isAssignable: false }),
    ],
    users: [
      user(SUPER_ID, 'ADMIN', 'role-admin', true),
      user(ADMIN_ID, 'ADMIN', 'role-admin'),
      user(DEMOTED_ID, 'ADMIN', 'role-admin'),
      user(MEMBER_ID, 'USER', 'role-user'),
    ],
    sessions: [session('s-a', DEMOTED_ID), session('s-b', DEMOTED_ID), session('s-m', MEMBER_ID)],
  });
}

export type RbacHarness = {
  db: FakeRbacDb;
  users: UsersService;
  roles: RolesService;
  publish: Mock;
  revoke: Mock;
  /** Payloads published under one routing key. */
  published: (pattern: string) => Record<string, unknown>[];
};

export function buildRbacHarness(db: FakeRbacDb = buildRbacDb()): RbacHarness {
  const prisma = prismaDouble(db);
  const publish = vi.fn().mockResolvedValue(undefined);
  const revoke = vi.fn().mockResolvedValue(undefined);
  const audit = new RbacAuditService({ publish } as never);
  const roles = new RolesService(new RolesRepository(prisma), audit);
  const users = new UsersService(
    new UsersRepository(prisma),
    { publish } as never,
    {} as never,
    { findDefault: vi.fn().mockResolvedValue(null) } as never,
    {} as never,
    { revoke, requirePasswordChange: vi.fn(), passwordChangeCompleted: vi.fn() } as never,
    new UserRoleRepository(prisma),
    audit,
  );
  const published = (pattern: string): Record<string, unknown>[] =>
    publish.mock.calls
      .filter((call) => call[0] === pattern)
      .map((call) => call[1] as Record<string, unknown>);
  return { db, users, roles, publish, revoke, published };
}
