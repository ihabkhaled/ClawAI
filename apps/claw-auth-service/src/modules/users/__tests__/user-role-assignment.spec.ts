// Role assignment end to end through the real users service and repositories (2026-11-30 RBAC fix):
// users.role and users.role_id move together, sessions close with them, custom roles are assignable,
// admin authority needs the super administrator, and every change leaves an audit entry.
import { EventPattern, Permission } from '@claw/shared-types';
import { UserRole, UserStatus } from '../../../common/enums';
import { RBAC_ROLE_ASSIGNED_EVENT } from '../../roles/constants/rbac-audit.constants';
import {
  ADMIN_ID,
  buildRbacHarness,
  DEMOTED_ID,
  MEMBER_ID,
  type RbacHarness,
  SUPER_ID,
} from './support/rbac-harness';

const newUser = {
  email: 'new@example.com',
  username: 'new-user',
  password: ['Str0ng', '!pass'].join(''),
};

describe('role assignment', () => {
  let h: RbacHarness;

  beforeEach(() => {
    h = buildRbacHarness();
  });

  describe('demoting an administrator', () => {
    it('moves both role columns, so no admin permission is left to resolve', async () => {
      await h.users.changeRole(DEMOTED_ID, { role: UserRole.USER }, SUPER_ID);

      expect(h.db.userRow(DEMOTED_ID)).toMatchObject({ role: 'USER', roleId: 'role-user' });
      const row = h.db.userRow(DEMOTED_ID);
      await expect(h.roles.resolvePermissionsForUser(row.roleId, row.role)).resolves.not.toContain(
        Permission.ADMIN_USERS_MANAGE,
      );
    });

    it('closes every session and publishes the ids to the revocation cache', async () => {
      await h.users.changeRole(DEMOTED_ID, { role: UserRole.USER }, SUPER_ID);

      expect(h.db.openSessionIds(DEMOTED_ID)).toEqual([]);
      expect(h.db.tables.sessions[0]).toMatchObject({
        terminationReason: 'ACCOUNT_CHANGED',
        terminatedByUserId: SUPER_ID,
      });
      expect(h.revoke).toHaveBeenCalledWith(['s-a', 's-b']);
      expect(h.db.openSessionIds(MEMBER_ID)).toEqual(['s-m']);
    });

    it('keeps the old role when the session closure fails: one transaction', async () => {
      h.db.failSessionWrite = true;

      await expect(
        h.users.changeRole(DEMOTED_ID, { role: UserRole.USER }, SUPER_ID),
      ).rejects.toThrow('session write failed');

      expect(h.db.userRow(DEMOTED_ID)).toMatchObject({ role: 'ADMIN', roleId: 'role-admin' });
      expect(h.revoke).not.toHaveBeenCalled();
      expect(h.published(RBAC_ROLE_ASSIGNED_EVENT)).toEqual([]);
    });

    it('locks the account and both roles before judging them', async () => {
      await h.users.changeRole(DEMOTED_ID, { role: UserRole.USER }, SUPER_ID);

      expect(h.db.locks).toEqual([`users:${DEMOTED_ID}`, 'roles:role-admin', 'roles:role-user']);
    });

    it('works the same through PATCH /users/:id, with the other fields in the same write', async () => {
      await h.users.updateUser(DEMOTED_ID, { role: UserRole.USER, firstName: 'Ada' }, SUPER_ID);

      expect(h.db.userRow(DEMOTED_ID)).toMatchObject({
        role: 'USER',
        roleId: 'role-user',
        firstName: 'Ada',
      });
      expect(h.revoke).toHaveBeenCalledWith(['s-a', 's-b']);
      expect(h.published(RBAC_ROLE_ASSIGNED_EVENT)).toHaveLength(1);
      expect(h.published(EventPattern.USER_UPDATED)).toHaveLength(1);
    });

    it('leaves sessions and roles alone when PATCH /users/:id names no role', async () => {
      await h.users.updateUser(MEMBER_ID, { firstName: 'Ada' }, ADMIN_ID);

      expect(h.db.openSessionIds(MEMBER_ID)).toEqual(['s-m']);
      expect(h.published(RBAC_ROLE_ASSIGNED_EVENT)).toEqual([]);
    });

    it('is refused for an ordinary administrator, and nothing moves', async () => {
      await expect(
        h.users.changeRole(DEMOTED_ID, { role: UserRole.USER }, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });

      expect(h.db.userRow(DEMOTED_ID).role).toBe('ADMIN');
      expect(h.db.openSessionIds(DEMOTED_ID)).toEqual(['s-a', 's-b']);
    });

    it('never lets the super administrator be demoted, even by themselves', async () => {
      await expect(
        h.users.changeRole(SUPER_ID, { role: UserRole.USER }, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_IMMUTABLE' });
      await expect(
        h.users.changeRole(SUPER_ID, { roleId: 'role-writer' }, SUPER_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_SELF_LOCKED' });
    });

    it('repairs a row left mismatched by the old bug when the role is saved again', async () => {
      h.db.userRow(DEMOTED_ID).role = 'USER';

      // The stale ADMIN grants make this administrator-class: only the super administrator may.
      await expect(
        h.users.changeRole(DEMOTED_ID, { role: UserRole.USER }, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });
      await h.users.changeRole(DEMOTED_ID, { role: UserRole.USER }, SUPER_ID);

      expect(h.db.userRow(DEMOTED_ID).roleId).toBe('role-user');
      expect(h.revoke).toHaveBeenCalledWith(['s-a', 's-b']);
    });
  });

  describe('promoting and no-op changes', () => {
    it('promotes with both columns, for the super administrator only', async () => {
      await expect(
        h.users.changeRole(MEMBER_ID, { role: UserRole.ADMIN }, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });

      await h.users.changeRole(MEMBER_ID, { role: UserRole.ADMIN }, SUPER_ID);

      expect(h.db.userRow(MEMBER_ID)).toMatchObject({ role: 'ADMIN', roleId: 'role-admin' });
      expect(h.revoke).toHaveBeenCalledWith(['s-m']);
    });

    it('does not sign anyone out when neither column moves', async () => {
      await h.users.changeRole(MEMBER_ID, { role: UserRole.USER }, ADMIN_ID);

      expect(h.db.openSessionIds(MEMBER_ID)).toEqual(['s-m']);
      expect(h.revoke).not.toHaveBeenCalled();
      expect(h.published(RBAC_ROLE_ASSIGNED_EVENT)).toEqual([]);
      expect(h.published(EventPattern.USER_ROLE_CHANGED)).toEqual([]);
    });

    it('links a legacy enum with no role of its own to the USER system role', async () => {
      await h.users.changeRole(MEMBER_ID, { role: UserRole.OPERATOR }, ADMIN_ID);

      expect(h.db.userRow(MEMBER_ID)).toMatchObject({ role: 'OPERATOR', roleId: 'role-user' });
    });
  });

  describe('custom roles', () => {
    it('assigns one by id and stores the safe enum USER', async () => {
      const result = await h.users.changeRole(MEMBER_ID, { roleId: 'role-writer' }, ADMIN_ID);

      expect(result).toMatchObject({ role: 'USER', roleId: 'role-writer' });
      expect(h.revoke).toHaveBeenCalledWith(['s-m']);
    });

    it.each(['role-support', 'role-plugins'])(
      'needs the super administrator to hand out admin authority (%s)',
      async (roleId) => {
        await expect(h.users.changeRole(MEMBER_ID, { roleId }, ADMIN_ID)).rejects.toMatchObject({
          code: 'SUPER_ADMIN_REQUIRED',
        });
        expect(h.db.userRow(MEMBER_ID).roleId).toBe('role-user');

        await h.users.changeRole(MEMBER_ID, { roleId }, SUPER_ID);

        // Even with ADMIN_* grants the stored enum never reaches the ADMIN token bypass.
        expect(h.db.userRow(MEMBER_ID)).toMatchObject({ role: 'USER', roleId });
      },
    );

    it('needs the super administrator to take admin authority away again', async () => {
      await h.users.changeRole(MEMBER_ID, { roleId: 'role-support' }, SUPER_ID);

      await expect(
        h.users.changeRole(MEMBER_ID, { role: UserRole.USER }, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });
    });

    it('treats the ADMIN system role picked by id as the ADMIN enum', async () => {
      await expect(
        h.users.changeRole(MEMBER_ID, { roleId: 'role-admin' }, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });
      await h.users.changeRole(MEMBER_ID, { roleId: 'role-admin' }, SUPER_ID);

      expect(h.db.userRow(MEMBER_ID).role).toBe('ADMIN');
    });

    it('refuses an unknown role id and a role marked not assignable', async () => {
      await expect(
        h.users.changeRole(MEMBER_ID, { roleId: 'role-ghost' }, SUPER_ID),
      ).rejects.toMatchObject({ code: 'ENTITY_NOT_FOUND' });
      await expect(
        h.users.changeRole(MEMBER_ID, { roleId: 'role-retired' }, SUPER_ID),
      ).rejects.toMatchObject({ code: 'ROLE_NOT_ASSIGNABLE' });
      expect(h.db.userRow(MEMBER_ID).roleId).toBe('role-user');
    });

    it('creates a user with a custom role', async () => {
      const created = await h.users.create({ ...newUser, roleId: 'role-writer' }, ADMIN_ID);

      expect(created).toMatchObject({ role: 'USER', roleId: 'role-writer' });
      expect(h.published(RBAC_ROLE_ASSIGNED_EVENT)[0]).toMatchObject({
        actorUserId: ADMIN_ID,
        targetUserId: created.id,
        change: 'USER_CREATED',
        before: null,
        after: { role: 'USER', roleId: 'role-writer', roleSlug: 'WRITER' },
      });
    });

    it('creates no row when an ordinary administrator picks an admin-class role', async () => {
      const before = h.db.tables.users.length;

      await expect(
        h.users.create({ ...newUser, roleId: 'role-support' }, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });
      await expect(
        h.users.create({ ...newUser, roleId: 'role-admin' }, ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });

      expect(h.db.tables.users).toHaveLength(before);
    });

    it('creates a VIEWER linked to the USER role when no role is named', async () => {
      const created = await h.users.create(newUser, ADMIN_ID);

      expect(created).toMatchObject({
        role: UserRole.VIEWER,
        roleId: 'role-user',
        status: UserStatus.ACTIVE,
      });
    });
  });

  describe('audit trail', () => {
    it('records actor, target, before and after, and no personal data', async () => {
      await h.users.changeRole(DEMOTED_ID, { role: UserRole.USER }, SUPER_ID);

      const [entry] = h.published(RBAC_ROLE_ASSIGNED_EVENT);
      expect(entry).toMatchObject({
        actorUserId: SUPER_ID,
        targetUserId: DEMOTED_ID,
        change: 'USER_ROLE_CHANGED',
        before: { role: 'ADMIN', roleId: 'role-admin', roleSlug: 'ADMIN' },
        after: { role: 'USER', roleId: 'role-user', roleSlug: 'USER' },
      });
      expect(JSON.stringify(entry)).not.toContain('@example.com');
      expect(Object.keys(entry?.['before'] as object)).toEqual(['role', 'roleId', 'roleSlug']);
    });

    it('does not fail a committed change when the broker refuses the audit entry', async () => {
      h.publish.mockImplementation((pattern: string) =>
        pattern === RBAC_ROLE_ASSIGNED_EVENT
          ? Promise.reject(new Error('broker down'))
          : Promise.resolve(),
      );

      await expect(
        h.users.changeRole(DEMOTED_ID, { role: UserRole.USER }, SUPER_ID),
      ).resolves.toMatchObject({ role: 'USER' });
    });
  });
});
