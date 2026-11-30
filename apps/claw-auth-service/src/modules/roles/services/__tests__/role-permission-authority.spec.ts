// Role permission writes through the real service and repository (2026-11-30 RBAC fix): the
// super-administrator rule on assigned custom roles, the offered-default ledger, safe deletion,
// audit entries, and permissions resolved from the account rather than the token.
import { Permission } from '@claw/shared-types';
import {
  ADMIN_ID,
  buildRbacHarness,
  DEMOTED_ID,
  MEMBER_ID,
  type RbacHarness,
  SUPER_ID,
} from '../../../users/__tests__/support/rbac-harness';
import { RBAC_ROLE_PERMISSIONS_CHANGED_EVENT } from '../../constants/rbac-audit.constants';

const WITH_ADMIN = [Permission.CHAT_USE, Permission.ADMIN_USERS_MANAGE];

describe('role permission authority', () => {
  let h: RbacHarness;

  beforeEach(() => {
    h = buildRbacHarness();
  });

  describe('a custom role gaining admin authority', () => {
    it('needs the super administrator once somebody holds the role', async () => {
      h.db.userRow(MEMBER_ID).roleId = 'role-writer';

      await expect(
        h.roles.setPermissions('role-writer', WITH_ADMIN, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });
      expect(h.db.roleById('role-writer').permissions).toEqual([Permission.CHAT_USE]);

      await h.roles.setPermissions('role-writer', WITH_ADMIN, SUPER_ID);
      expect(h.db.roleById('role-writer').permissions).toEqual(WITH_ADMIN);
    });

    it('is open while nobody holds it, because assigning it is gated instead', async () => {
      await h.roles.setPermissions('role-writer', WITH_ADMIN, ADMIN_ID);

      await expect(
        h.users.changeRole(MEMBER_ID, { roleId: 'role-writer' }, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });
    });

    it('lets an ordinary administrator keep or drop admin authority it already had', async () => {
      h.db.userRow(MEMBER_ID).roleId = 'role-support';

      await h.roles.setPermissions(
        'role-support',
        [Permission.ADMIN_USAGE_VIEW, Permission.CHAT_USE],
        ADMIN_ID,
      );
      await h.roles.setPermissions('role-support', [Permission.CHAT_USE], ADMIN_ID);

      expect(h.db.roleById('role-support').permissions).toEqual([Permission.CHAT_USE]);
    });

    it('locks the role before counting its holders', async () => {
      await h.roles.setPermissions('role-writer', [Permission.CHAT_USE], ADMIN_ID);

      expect(h.db.locks).toEqual(['roles:role-writer']);
    });
  });

  describe('offered-default ledger on a system role', () => {
    it('marks a removed default and the new grants as offered', async () => {
      await h.roles.setPermissions(
        'role-user',
        [Permission.CHAT_USE, Permission.MEMORY_USE],
        SUPER_ID,
      );

      expect(h.db.roleById('role-user').offeredPermissions).toEqual([
        Permission.CHAT_USE,
        Permission.BILLING_CREDIT_TOPUP,
        Permission.MEMORY_USE,
      ]);
    });

    it('keeps no ledger on a custom role', async () => {
      await h.roles.setPermissions('role-writer', [], ADMIN_ID);

      expect(h.db.roleById('role-writer').offeredPermissions).toEqual([]);
    });
  });

  describe('deleting a role', () => {
    it('refuses while a user holds it and deletes it once nobody does', async () => {
      h.db.userRow(MEMBER_ID).roleId = 'role-writer';
      await expect(h.roles.deleteRole('role-writer', ADMIN_ID)).rejects.toMatchObject({
        code: 'ROLE_HAS_USERS',
      });

      h.db.userRow(MEMBER_ID).roleId = 'role-user';
      await h.roles.deleteRole('role-writer', ADMIN_ID);

      expect(h.db.tables.roles.map((role) => role.id)).not.toContain('role-writer');
    });
  });

  describe('audit trail', () => {
    it('records actor, role, before, after, the delta and how many users it reaches', async () => {
      h.db.userRow(MEMBER_ID).roleId = 'role-writer';

      await h.roles.setPermissions('role-writer', [Permission.FILES_USE], ADMIN_ID);

      expect(h.published(RBAC_ROLE_PERMISSIONS_CHANGED_EVENT)[0]).toMatchObject({
        actorUserId: ADMIN_ID,
        roleId: 'role-writer',
        roleSlug: 'WRITER',
        change: 'ROLE_PERMISSIONS_SET',
        before: [Permission.CHAT_USE],
        after: [Permission.FILES_USE],
        added: [Permission.FILES_USE],
        removed: [Permission.CHAT_USE],
        affectedUserCount: 1,
      });
    });

    it('records a deletion with the grants it removed', async () => {
      await h.roles.deleteRole('role-writer', ADMIN_ID);

      expect(h.published(RBAC_ROLE_PERMISSIONS_CHANGED_EVENT)[0]).toMatchObject({
        change: 'ROLE_DELETED',
        before: [Permission.CHAT_USE],
        after: [],
      });
    });

    it('records nothing for a refused change', async () => {
      await expect(
        h.roles.setPermissions('role-user', [Permission.CHAT_USE], ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });

      expect(h.published(RBAC_ROLE_PERMISSIONS_CHANGED_EVENT)).toEqual([]);
    });
  });

  describe('permissions for a request', () => {
    it('honours the custom role the account holds, not the USER defaults', async () => {
      h.db.userRow(MEMBER_ID).roleId = 'role-writer';

      await expect(h.roles.resolvePermissionsForRequest(MEMBER_ID)).resolves.toEqual([
        Permission.CHAT_USE,
      ]);
    });

    it('stops granting admin permissions the moment the row is demoted', async () => {
      await h.users.changeRole(DEMOTED_ID, { role: 'USER' as never }, SUPER_ID);

      await expect(h.roles.resolvePermissionsForRequest(DEMOTED_ID)).resolves.not.toContain(
        Permission.ADMIN_USERS_MANAGE,
      );
    });

    it('keeps an ADMIN on the ADMIN system role even with a stale role id', async () => {
      h.db.userRow(ADMIN_ID).roleId = 'role-user';

      await expect(h.roles.resolvePermissionsForRequest(ADMIN_ID)).resolves.toContain(
        Permission.ADMIN_USERS_MANAGE,
      );
    });

    it('grants nothing to a deleted account', async () => {
      await expect(h.roles.resolvePermissionsForRequest('gone')).resolves.toEqual([]);
    });
  });
});
