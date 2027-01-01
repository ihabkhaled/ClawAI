// A custom role with admin permissions is administrator authority, so cutting off or re-keying its
// holder needs the super administrator, exactly like for an ADMIN (the gap ADR-240 left open).
// Real users service and repositories over the in-memory database.
import { Permission } from '@claw/shared-types';
import { BanDurationUnit, UserStatus } from '../../../common/enums';
import { UserAdminActionsService } from '../services/user-admin-actions.service';
import { UsersRepository } from '../repositories/users.repository';
import {
  ADMIN_ID,
  buildRbacHarness,
  MEMBER_ID,
  type RbacHarness,
  SUPER_ID,
} from './support/rbac-harness';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

vi.mock('@common/utilities', () => ({
  hashPassword: vi.fn().mockResolvedValue('hashed-password'),
  verifyPassword: vi.fn(),
}));

describe('administrator-class accounts held through a custom role', () => {
  let h: RbacHarness;
  let actions: UserAdminActionsService;

  const holdRole = (roleId: string): void => {
    h.db.userRow(MEMBER_ID).roleId = roleId;
  };

  beforeEach(() => {
    h = buildRbacHarness();
    actions = new UserAdminActionsService(
      new UsersRepository(prismaDouble(h.db)),
      h.users,
      { revoke: h.revoke, requirePasswordChange: vi.fn() } as never,
      { publish: h.publish } as never,
      { markForLifetimeBan: vi.fn(), liftForUser: vi.fn() } as never,
      { liftForUser: vi.fn(), publishCutOff: vi.fn() } as never,
    );
  });

  const attempts: [string, (actorId: string) => Promise<unknown>][] = [
    ['deactivate', (actor) => h.users.deactivateUser(MEMBER_ID, actor)],
    ['reactivate', (actor) => h.users.reactivateUser(MEMBER_ID, actor)],
    [
      'suspend through PATCH',
      (actor) => h.users.updateUser(MEMBER_ID, { status: UserStatus.SUSPENDED }, actor),
    ],
    [
      'ban',
      (actor) => actions.ban(MEMBER_ID, { unit: BanDurationUnit.LIFETIME, reason: 'x' }, actor),
    ],
    ['set password', (actor) => actions.setPassword(MEMBER_ID, { mode: 'GENERATE' }, actor)],
    ['end sessions', (actor) => h.users.assertSessionsManageable(MEMBER_ID, actor)],
  ];

  describe.each(['role-support', 'role-plugins'])('holder of %s', (roleId) => {
    it.each(attempts)('refuses %s by an ordinary administrator', async (_name, attempt) => {
      holdRole(roleId);

      await expect(attempt(ADMIN_ID)).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });

      expect(h.db.userRow(MEMBER_ID)).toMatchObject({ status: 'ACTIVE', bannedAt: null });
      expect(h.db.userRow(MEMBER_ID)['passwordHash']).toBeUndefined();
      expect(h.db.openSessionIds(MEMBER_ID)).toEqual(['s-m']);
    });

    it.each(attempts)('lets the super administrator %s', async (_name, attempt) => {
      holdRole(roleId);

      await expect(attempt(SUPER_ID)).resolves.not.toThrow();
    });
  });

  it.each(attempts)(
    'leaves a custom role without admin permissions to any administrator: %s',
    async (_name, attempt) => {
      holdRole('role-writer');

      await expect(attempt(ADMIN_ID)).resolves.not.toThrow();
    },
  );

  it('judges the role as it is now, not the name of the account', async () => {
    h.db.roleById('role-writer').permissions.push(Permission.ADMIN_LOGS_VIEW);
    holdRole('role-writer');

    await expect(h.users.deactivateUser(MEMBER_ID, ADMIN_ID)).rejects.toMatchObject({
      code: 'SUPER_ADMIN_REQUIRED',
    });
  });

  describe('suspending through PATCH /users/:id', () => {
    it('closes every session and publishes the ids', async () => {
      await h.users.updateUser(MEMBER_ID, { status: UserStatus.SUSPENDED }, ADMIN_ID);

      expect(h.db.userRow(MEMBER_ID).status).toBe('SUSPENDED');
      expect(h.db.openSessionIds(MEMBER_ID)).toEqual([]);
      expect(h.revoke).toHaveBeenCalledWith(['s-m']);
      expect(h.db.tables.sessions.find((row) => row.id === 's-m')).toMatchObject({
        terminationReason: 'ACCOUNT_DEACTIVATED',
      });
    });

    it('closes sessions for any status that is not ACTIVE', async () => {
      await h.users.updateUser(MEMBER_ID, { status: UserStatus.PENDING }, ADMIN_ID);

      expect(h.db.openSessionIds(MEMBER_ID)).toEqual([]);
    });

    it('keeps sessions when the status is saved as ACTIVE or only the name changes', async () => {
      await h.users.updateUser(MEMBER_ID, { status: UserStatus.ACTIVE }, ADMIN_ID);
      await h.users.updateUser(MEMBER_ID, { firstName: 'Ada' }, ADMIN_ID);

      expect(h.db.openSessionIds(MEMBER_ID)).toEqual(['s-m']);
      expect(h.revoke).not.toHaveBeenCalled();
    });
  });
});
