import { type Mock, vi } from 'vitest';
import { Permission, UserRole } from '@claw/shared-types';
import { RolesService } from '../roles.service';
import { type RolesRepository } from '../../repositories/roles.repository';

const adminRole = {
  id: 'role-admin',
  slug: UserRole.ADMIN,
  name: 'Administrator',
  description: null,
  isSystem: true,
  isAssignable: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  permissions: [
    { permission: Permission.ADMIN_PERMISSIONS_MANAGE },
    { permission: Permission.CHAT_USE },
  ],
};

const customRole = {
  ...adminRole,
  id: 'role-support',
  slug: 'SUPPORT',
  name: 'Support',
  isSystem: false,
  permissions: [{ permission: Permission.ADMIN_USAGE_VIEW }],
};

const replaced = {
  role: { ...customRole, permissions: [{ permission: Permission.CHAT_USE }] },
  before: [Permission.ADMIN_USAGE_VIEW],
  userCount: 0,
};

const mockRepo = (): Record<keyof RolesRepository, Mock> => ({
  findAll: vi.fn(),
  findById: vi.fn(),
  findBySlug: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  deleteUnlessAssigned: vi.fn(),
  replacePermissions: vi.fn(),
  findUserRoleFacts: vi.fn(),
  isSuperAdminActor: vi.fn().mockResolvedValue(true),
});

describe('RolesService', () => {
  let service: RolesService;
  let repo: ReturnType<typeof mockRepo>;

  beforeEach(() => {
    repo = mockRepo();
    service = new RolesService(
      repo as unknown as RolesRepository,
      { recordRolePermissions: vi.fn() } as never,
    );
  });

  describe('resolvePermissionsForUser', () => {
    it('resolves by roleId when present', async () => {
      repo.findById.mockResolvedValue(adminRole);
      const perms = await service.resolvePermissionsForUser('role-admin', UserRole.ADMIN);
      expect(perms).toContain(Permission.ADMIN_PERMISSIONS_MANAGE);
      expect(repo.findById).toHaveBeenCalledWith('role-admin');
    });

    it('falls back to USER slug for legacy non-admin users with no roleId', async () => {
      repo.findBySlug.mockResolvedValue(customRole);
      await service.resolvePermissionsForUser(null, UserRole.VIEWER);
      expect(repo.findBySlug).toHaveBeenCalledWith(UserRole.USER);
    });

    it('falls back to ADMIN slug for legacy admin users with no roleId', async () => {
      repo.findBySlug.mockResolvedValue(adminRole);
      await service.resolvePermissionsForUser(null, UserRole.ADMIN);
      expect(repo.findBySlug).toHaveBeenCalledWith(UserRole.ADMIN);
    });

    it('drops unknown permission strings not in the catalog', async () => {
      repo.findById.mockResolvedValue({
        ...customRole,
        permissions: [{ permission: 'GHOST_PERMISSION' }, { permission: Permission.CHAT_USE }],
      });
      const perms = await service.resolvePermissionsForUser('role-support', UserRole.USER);
      expect(perms).toEqual([Permission.CHAT_USE]);
    });
  });

  describe('setPermissions lockout guard', () => {
    it('rejects stripping ADMIN_PERMISSIONS_MANAGE from the ADMIN system role', async () => {
      repo.findById.mockResolvedValue(adminRole);
      await expect(
        service.setPermissions('role-admin', [Permission.CHAT_USE], 'super-1'),
      ).rejects.toThrow(/ADMIN_PERMISSIONS_MANAGE/);
      expect(repo.replacePermissions).not.toHaveBeenCalled();
    });

    it('allows editing a custom role freely', async () => {
      repo.findById.mockResolvedValue(customRole);
      repo.replacePermissions.mockResolvedValue(replaced);
      await service.setPermissions('role-support', [Permission.CHAT_USE], 'admin-2');
      expect(repo.replacePermissions).toHaveBeenCalledWith(
        'role-support',
        [Permission.CHAT_USE],
        expect.any(Function),
      );
    });

    it('refuses a non-super administrator editing a SYSTEM role, before the lockout guard', async () => {
      // A system role's grant set is what every administrator's authority is made
      // of, so degrading it is an attack on the super administrator that never
      // touches the super administrator's user row.
      repo.findById.mockResolvedValue(adminRole);
      repo.isSuperAdminActor.mockResolvedValue(false);

      await expect(
        service.setPermissions('role-admin', [Permission.ADMIN_PERMISSIONS_MANAGE], 'admin-2'),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });
      expect(repo.replacePermissions).not.toHaveBeenCalled();
    });

    it('lets a non-super administrator edit a CUSTOM role', async () => {
      repo.findById.mockResolvedValue(customRole);
      repo.isSuperAdminActor.mockResolvedValue(false);
      repo.replacePermissions.mockResolvedValue(replaced);

      await service.setPermissions('role-support', [Permission.CHAT_USE], 'admin-2');

      expect(repo.replacePermissions).toHaveBeenCalledWith(
        'role-support',
        [Permission.CHAT_USE],
        expect.any(Function),
      );
    });
  });

  describe('deleteRole', () => {
    it('refuses to delete a system role', async () => {
      repo.findById.mockResolvedValue(adminRole);
      await expect(service.deleteRole('role-admin', 'a')).rejects.toThrow(/System roles/);
    });

    it('refuses to delete a role with assigned users', async () => {
      repo.findById.mockResolvedValue(customRole);
      repo.deleteUnlessAssigned.mockResolvedValue(2);
      await expect(service.deleteRole('role-support', 'a')).rejects.toThrow(/still assigned/);
    });

    it('deletes an empty custom role', async () => {
      repo.findById.mockResolvedValue(customRole);
      repo.deleteUnlessAssigned.mockResolvedValue(0);
      await service.deleteRole('role-support', 'a');
      expect(repo.deleteUnlessAssigned).toHaveBeenCalledWith('role-support');
    });
  });

  describe('createRole', () => {
    it('rejects a duplicate slug', async () => {
      repo.findBySlug.mockResolvedValue(customRole);
      await expect(
        service.createRole(
          { slug: 'SUPPORT', name: 'x', isAssignable: true, permissions: [] },
          'a',
        ),
      ).rejects.toThrow(/already exists/);
    });

    it('records who created the role and what it grants', async () => {
      const recordRolePermissions = vi.fn();
      const audited = new RolesService(
        repo as unknown as RolesRepository,
        { recordRolePermissions } as never,
      );
      repo.findBySlug.mockResolvedValue(null);
      repo.create.mockResolvedValue(customRole);

      await audited.createRole(
        { slug: 'SUPPORT', name: 'x', isAssignable: true, permissions: [] },
        'admin-9',
      );

      expect(recordRolePermissions).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: 'admin-9',
          roleId: 'role-support',
          change: 'ROLE_CREATED',
          before: [],
          after: [Permission.ADMIN_USAGE_VIEW],
        }),
      );
    });
  });
});
