import { type Mock, vi } from 'vitest';
import { CreditFallbackMode } from '../../../generated/prisma';
import { UsersService } from '../services/users.service';
import { type UsersRepository } from '../repositories/users.repository';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { DuplicateEntityException, EntityNotFoundException } from '../../../common/errors';
import { UserRole, UserStatus } from '../../../common/enums';
import { validatePasswordStrength } from '../service.utilities/password-policy.utility';
import { verifyPassword } from '@common/utilities';
import { updateUserSchema } from '../dto/update-user.dto';
import { type AuthEmailAdapter } from '../../auth/adapters/auth-email.adapter';
import { type RbacAuditService } from '../../roles/services/rbac-audit.service';
import { type UserRoleRepository } from '../repositories/user-role.repository';
import { type PlansRepository } from '../../plans/repositories/plans.repository';
import { type SessionRevocationCacheService } from '../../auth/services/session-revocation-cache.service';

vi.mock('@common/utilities', () => ({
  hashPassword: vi.fn().mockResolvedValue('hashed-password'),
  verifyPassword: vi.fn(),
}));

const mockUser = {
  id: 'user-1',
  email: 'test@example.com',
  username: 'testuser',
  passwordHash: 'hashed',
  role: UserRole.VIEWER,
  status: UserStatus.ACTIVE,
  isSuperAdmin: false,
  emailVerifiedAt: new Date(),
  firstName: null,
  lastName: null,
  phone: null,
  registrationIp: null,
  registrationCountryCode: null,
  lastSeenAt: null,
  bannedAt: null,
  bannedUntil: null,
  banReason: null,
  bannedByUserId: null,
  mustChangePassword: false,
  roleId: null,
  activePlanId: null,
  languagePreference: 'EN' as const,
  appearancePreference: 'SYSTEM' as const,
  currencyPreferenceMode: 'AUTO' as const,
  preferredCountryCode: null,
  preferredCurrencyCode: null,
  ttsVoice: null as string | null,
  creditFallbackMode: CreditFallbackMode.FALLBACK,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockRepository = (): Record<keyof UsersRepository, Mock> => ({
  create: vi.fn(),
  activateAndVerify: vi.fn(),
  findById: vi.fn(),
  findByEmail: vi.fn(),
  findByUsername: vi.fn(),
  findActiveProfilesByIds: vi.fn(),
  findActiveProfileByUsername: vi.fn(),
  findAll: vi.fn(),
  updateById: vi.fn(),
  deleteById: vi.fn(),
  countAll: vi.fn(),
  updatePreferences: vi.fn(),
  revokeOtherSessionsReturningIds: vi.fn(),
  revokeSessionsReturningIds: vi.fn(),
  clearBan: vi.fn(),
  touchLastSeen: vi.fn(),
  countPresence: vi.fn(),
  touchClientPresence: vi.fn(),
  countOnlineByClient: vi.fn(),
  findByIdWithPresence: vi.fn(),
  findIdsPendingPasswordChange: vi.fn(),
  findStandingByIds: vi.fn(),
});

const mockRabbitMQ = (): Partial<Record<keyof RabbitMQService, Mock>> => ({
  publish: vi.fn().mockResolvedValue(void 0),
});

const SUPER_ADMIN_ID = 'super-1';
const superAdminRow = { ...mockUser, id: SUPER_ADMIN_ID, isSuperAdmin: true, role: UserRole.ADMIN };
const adminRow = { ...mockUser, id: 'admin-2', role: UserRole.ADMIN };

/** Resolves the actor lookup assertSuperAdminActor performs against the repository. */
const actorIsSuperAdmin = (
  repository: ReturnType<typeof mockRepository>,
  target: unknown,
): void => {
  repository.findById.mockImplementation((id: string) =>
    Promise.resolve(id === SUPER_ADMIN_ID ? superAdminRow : target),
  );
};

describe('UsersService', () => {
  let service: UsersService;
  let repository: ReturnType<typeof mockRepository>;
  let rabbitMQ: ReturnType<typeof mockRabbitMQ>;
  let authEmailAdapter: { sendTemporaryPassword: Mock };
  let userRoles: { createWithRole: Mock; changeRole: Mock };
  let rbacAudit: { recordRoleAssignment: Mock };
  let plansRepository: {
    findDefault: Mock;
    assignDefaultPlan: Mock;
    assignTrialPlanOnce: Mock;
  };
  let userDeletionOutbox: { deleteAccount: Mock };
  let revokeCache: Mock;
  let requirePasswordChange: Mock;
  let passwordChangeCompleted: Mock;

  beforeEach(() => {
    repository = mockRepository();
    rabbitMQ = mockRabbitMQ();
    authEmailAdapter = { sendTemporaryPassword: vi.fn() };
    userRoles = { createWithRole: vi.fn(), changeRole: vi.fn() };
    rbacAudit = { recordRoleAssignment: vi.fn() };
    plansRepository = {
      findDefault: vi.fn().mockResolvedValue(null),
      assignDefaultPlan: vi.fn(),
      assignTrialPlanOnce: vi.fn(),
    };
    userDeletionOutbox = { deleteAccount: vi.fn() };
    revokeCache = vi.fn().mockResolvedValue(undefined);
    requirePasswordChange = vi.fn().mockResolvedValue(undefined);
    passwordChangeCompleted = vi.fn().mockResolvedValue(undefined);
    repository.revokeSessionsReturningIds.mockResolvedValue(['s1', 's2']);
    repository.revokeOtherSessionsReturningIds.mockResolvedValue(['s-other']);
    service = new UsersService(
      repository as unknown as UsersRepository,
      rabbitMQ as unknown as RabbitMQService,
      authEmailAdapter as unknown as AuthEmailAdapter,
      plansRepository as unknown as PlansRepository,
      userDeletionOutbox,
      {
        revoke: revokeCache,
        requirePasswordChange,
        passwordChangeCompleted,
      } as unknown as SessionRevocationCacheService,
      userRoles as unknown as UserRoleRepository,
      rbacAudit as unknown as RbacAuditService,
    );
  });

  describe('updateUser', () => {
    it('should update user username successfully', async () => {
      const updatedUser = { ...mockUser, username: 'renamed' };
      repository.findById.mockResolvedValue(mockUser);
      repository.findByUsername.mockResolvedValue(null);
      repository.updateById.mockResolvedValue(updatedUser);

      const result = await service.updateUser('user-1', { username: 'renamed' }, 'admin-1');

      expect(result.username).toBe('renamed');
      expect(repository.updateById).toHaveBeenCalledWith('user-1', {
        username: 'renamed',
        role: undefined,
        status: undefined,
      });
    });

    it('should throw EntityNotFoundException if user not found', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(
        service.updateUser('nonexistent', { username: 'renamed' }, 'admin-1'),
      ).rejects.toThrow(EntityNotFoundException);
    });

    it('should throw DuplicateEntityException if username already taken', async () => {
      repository.findById.mockResolvedValue(mockUser);
      repository.findByUsername.mockResolvedValue({ ...mockUser, id: 'other-user' });

      await expect(service.updateUser('user-1', { username: 'taken' }, 'admin-1')).rejects.toThrow(
        DuplicateEntityException,
      );
    });

    it('should ignore an email property and never pass it to updateById', async () => {
      repository.findById.mockResolvedValue(mockUser);
      repository.findByUsername.mockResolvedValue(null);
      repository.updateById.mockResolvedValue(mockUser);

      await service.updateUser(
        'user-1',
        updateUserSchema.parse({ email: 'taken@example.com' }),
        'admin-1',
      );

      expect(repository.findByEmail).not.toHaveBeenCalled();
      expect(repository.updateById).toHaveBeenCalledWith('user-1', {
        username: undefined,
        role: undefined,
        status: undefined,
      });
    });
  });

  describe('updateOwnProfile', () => {
    it('verifies the current password, updates only profile fields, and revokes the other sessions', async () => {
      const updatedUser = { ...mockUser, username: 'renamed' };
      repository.findById.mockResolvedValue(mockUser);
      vi.mocked(verifyPassword).mockResolvedValue(true);
      repository.findByUsername.mockResolvedValue(null);
      repository.updateById.mockResolvedValue(updatedUser);

      const result = await service.updateOwnProfile(
        'user-1',
        {
          currentPassword: 'CurrentPass1!',
          username: 'renamed',
        },
        'session-1',
      );

      expect(result.username).toBe('renamed');
      expect(repository.updateById).toHaveBeenCalledWith('user-1', {
        username: 'renamed',
      });
      expect(repository.revokeOtherSessionsReturningIds).toHaveBeenCalledWith(
        'user-1',
        'session-1',
        'ACCOUNT_CHANGED',
      );
      // The closed logins' ids are published so their access tokens die now (ADR-112).
      expect(revokeCache).toHaveBeenCalledWith(['s-other']);
      // The tab doing the rename stays signed in; a rename is not a credential change.
      expect(repository.revokeSessionsReturningIds).not.toHaveBeenCalled();
    });
    it('saves personal details without signing the user out everywhere', async () => {
      repository.findById.mockResolvedValue(mockUser);
      vi.mocked(verifyPassword).mockResolvedValue(true);
      repository.updateById.mockResolvedValue({
        ...mockUser,
        firstName: 'Ada',
        lastName: 'Lovelace',
        phone: '+14155550123',
      });

      await service.updateOwnProfile(
        'user-1',
        {
          currentPassword: 'CurrentPass1!',
          firstName: 'Ada',
          lastName: 'Lovelace',
          phone: '+14155550123',
        },
        'session-1',
      );

      expect(repository.updateById).toHaveBeenCalledWith('user-1', {
        username: undefined,
        firstName: 'Ada',
        lastName: 'Lovelace',
        phone: '+14155550123',
      });
      expect(repository.revokeOtherSessionsReturningIds).not.toHaveBeenCalled();
    });

    it('keeps sessions when the submitted username is unchanged', async () => {
      repository.findById.mockResolvedValue(mockUser);
      vi.mocked(verifyPassword).mockResolvedValue(true);
      repository.findByUsername.mockResolvedValue(null);
      repository.updateById.mockResolvedValue(mockUser);

      await service.updateOwnProfile(
        'user-1',
        {
          currentPassword: 'CurrentPass1!',
          username: mockUser.username,
        },
        'session-1',
      );

      expect(repository.revokeOtherSessionsReturningIds).not.toHaveBeenCalled();
    });

    it('rejects an incorrect current password without changing the profile', async () => {
      repository.findById.mockResolvedValue(mockUser);
      vi.mocked(verifyPassword).mockResolvedValue(false);

      await expect(
        service.updateOwnProfile(
          'user-1',
          {
            currentPassword: 'WrongPass1!',
            username: 'renamed',
          },
          'session-1',
        ),
      ).rejects.toMatchObject({ code: 'INVALID_CURRENT_PASSWORD' });
      expect(repository.updateById).not.toHaveBeenCalled();
    });
  });

  describe('deleteOwnAccount', () => {
    it('verifies the current password, revokes sessions, and deletes the user', async () => {
      repository.findById.mockResolvedValue(mockUser);
      vi.mocked(verifyPassword).mockResolvedValue(true);
      await service.deleteOwnAccount('user-1', { currentPassword: 'CurrentPass1!' });

      expect(userDeletionOutbox.deleteAccount).toHaveBeenCalledWith('user-1');
    });

    it('rejects an incorrect password without deleting the user', async () => {
      repository.findById.mockResolvedValue(mockUser);
      vi.mocked(verifyPassword).mockResolvedValue(false);

      await expect(
        service.deleteOwnAccount('user-1', { currentPassword: 'WrongPass1!' }),
      ).rejects.toMatchObject({ code: 'INVALID_CURRENT_PASSWORD' });
      expect(userDeletionOutbox.deleteAccount).not.toHaveBeenCalled();
    });
  });

  describe('deactivateUser', () => {
    it('rejects every attempt to deactivate the immutable super admin', async () => {
      repository.findById.mockResolvedValue({ ...mockUser, isSuperAdmin: true });

      await expect(service.deactivateUser('super-admin', 'admin-1')).rejects.toMatchObject({
        code: 'SUPER_ADMIN_IMMUTABLE',
      });
      expect(repository.updateById).not.toHaveBeenCalled();
      expect(repository.revokeSessionsReturningIds).not.toHaveBeenCalled();
    });

    it('should deactivate user and publish event', async () => {
      const deactivated = { ...mockUser, status: UserStatus.SUSPENDED };
      repository.findById.mockResolvedValue(mockUser);
      repository.updateById.mockResolvedValue(deactivated);

      const result = await service.deactivateUser('user-1', 'admin-1');

      expect(result.status).toBe(UserStatus.SUSPENDED);
      expect(repository.updateById).toHaveBeenCalledWith('user-1', {
        status: UserStatus.SUSPENDED,
      });
      expect(repository.revokeSessionsReturningIds).toHaveBeenCalledWith(
        'user-1',
        'ACCOUNT_DEACTIVATED',
      );
      // Otherwise a deactivated account's access token keeps working for up to 15 minutes (ADR-112).
      expect(revokeCache).toHaveBeenCalledWith(['s1', 's2']);
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.USER_DEACTIVATED,
        expect.objectContaining({
          userId: 'user-1',
          deactivatedBy: 'admin-1',
        }),
      );
    });

    it('should throw EntityNotFoundException if user not found', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(service.deactivateUser('nonexistent', 'admin-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });

  describe('reactivateUser', () => {
    it('should reactivate user', async () => {
      const suspendedUser = { ...mockUser, status: UserStatus.SUSPENDED };
      const reactivated = { ...mockUser, status: UserStatus.ACTIVE };
      repository.findById.mockResolvedValue(suspendedUser);
      repository.updateById.mockResolvedValue(reactivated);

      const result = await service.reactivateUser('user-1', 'admin-1');

      expect(result.status).toBe(UserStatus.ACTIVE);
      expect(repository.updateById).toHaveBeenCalledWith('user-1', {
        status: UserStatus.ACTIVE,
      });
    });

    it('should throw EntityNotFoundException if user not found', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(service.reactivateUser('nonexistent', 'admin-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });

  describe('changeRole', () => {
    it('rejects every attempt to demote the immutable super admin', async () => {
      repository.findById.mockResolvedValue({ ...mockUser, isSuperAdmin: true });

      await expect(
        service.changeRole('super-admin', { role: UserRole.USER }, 'admin-1'),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_IMMUTABLE' });
      expect(userRoles.changeRole).not.toHaveBeenCalled();
    });

    it('should change role and publish event', async () => {
      const updated = { ...mockUser, role: UserRole.OPERATOR };
      repository.findById.mockResolvedValue(mockUser);
      userRoles.changeRole.mockResolvedValue({
        user: updated,
        before: { role: UserRole.VIEWER, roleId: null, roleSlug: null, permissions: [] },
        after: { role: UserRole.OPERATOR, roleId: 'r', roleSlug: 'USER', permissions: [] },
        changed: true,
        revokedSessionIds: ['s0'],
      });

      const result = await service.changeRole('user-1', { role: UserRole.OPERATOR }, 'admin-1');

      // The ids closed in the transaction, plus any a racing refresh opened.
      expect(revokeCache).toHaveBeenCalledWith(['s0', 's1', 's2']);

      expect(result.role).toBe(UserRole.OPERATOR);
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.USER_ROLE_CHANGED,
        expect.objectContaining({
          userId: 'user-1',
          previousRole: UserRole.VIEWER,
          newRole: UserRole.OPERATOR,
          changedBy: 'admin-1',
        }),
      );
    });

    it('should throw EntityNotFoundException if user not found', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(
        service.changeRole('nonexistent', { role: UserRole.ADMIN }, 'admin-1'),
      ).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('create', () => {
    it('rejects weak password with WEAK_PASSWORD code', async () => {
      await expect(
        service.create(
          {
            email: 'a@b.c',
            username: 'a',
            password: 'weak',
            role: UserRole.OPERATOR,
          } as never,
          'admin-1',
        ),
      ).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });
    });

    it('rejects duplicate email with DuplicateEntityException', async () => {
      repository.findByEmail.mockResolvedValue(mockUser);
      await expect(
        service.create(
          {
            email: mockUser.email,
            username: 'newname',
            password: 'StrongPass1',
            role: UserRole.OPERATOR,
          } as never,
          'admin-1',
        ),
      ).rejects.toThrow(DuplicateEntityException);
    });

    it('rejects duplicate username with DuplicateEntityException', async () => {
      repository.findByEmail.mockResolvedValue(null);
      repository.findByUsername.mockResolvedValue(mockUser);
      await expect(
        service.create(
          {
            email: 'new@b.c',
            username: mockUser.username,
            password: 'StrongPass1',
            role: UserRole.OPERATOR,
          } as never,
          'admin-1',
        ),
      ).rejects.toThrow(DuplicateEntityException);
    });

    it('creates user, persists hash, and publishes USER_CREATED', async () => {
      repository.findByEmail.mockResolvedValue(null);
      repository.findByUsername.mockResolvedValue(null);
      userRoles.createWithRole.mockResolvedValue({
        user: {
          ...mockUser,
          id: 'new-1',
          email: 'new@b.c',
          username: 'newuser',
          role: UserRole.OPERATOR,
        },
        after: { role: UserRole.OPERATOR, roleId: 'r', roleSlug: 'USER', permissions: [] },
      });

      const result = await service.create(
        {
          email: 'new@b.c',
          username: 'newuser',
          password: 'StrongPass1',
          firstName: 'Ada',
          lastName: 'Lovelace',
          phone: '+441234567890',
          role: UserRole.OPERATOR,
        } as never,
        'admin-1',
      );

      expect(result.id).toBe('new-1');
      expect(userRoles.createWithRole).toHaveBeenCalledWith(
        expect.objectContaining({
          selection: { role: UserRole.OPERATOR },
          data: expect.objectContaining({
            email: 'new@b.c',
            username: 'newuser',
            firstName: 'Ada',
            lastName: 'Lovelace',
            phone: '+441234567890',
            status: 'ACTIVE',
            mustChangePassword: true,
          }),
        }),
      );
      const calledArgs = userRoles.createWithRole.mock.calls[0]?.[0].data;
      expect(calledArgs.passwordHash).not.toBe('StrongPass1'); // must be hashed
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.USER_CREATED,
        expect.objectContaining({ userId: 'new-1', email: 'new@b.c' }),
      );
    });
  });

  describe('issueTemporaryPassword', () => {
    it('does not update the password or revoke sessions when email delivery fails', async () => {
      const emailError = new Error('Email delivery failed');
      repository.findById.mockResolvedValue(mockUser);
      authEmailAdapter.sendTemporaryPassword.mockRejectedValue(emailError);

      await expect(service.issueTemporaryPassword(mockUser.id, 'actor-1')).rejects.toBe(emailError);

      expect(repository.updateById).not.toHaveBeenCalled();
      expect(repository.revokeSessionsReturningIds).not.toHaveBeenCalled();
      expect(rabbitMQ.publish).not.toHaveBeenCalled();
    });

    it('sends email, updates the password, and revokes sessions in order', async () => {
      repository.findById.mockResolvedValue(mockUser);
      repository.updateById.mockResolvedValue(undefined);

      await service.issueTemporaryPassword(mockUser.id, 'actor-2');

      expect(authEmailAdapter.sendTemporaryPassword).toHaveBeenCalledTimes(1);
      expect(repository.updateById).toHaveBeenCalledTimes(1);
      expect(repository.revokeSessionsReturningIds).toHaveBeenCalledTimes(1);

      expect(authEmailAdapter.sendTemporaryPassword.mock.invocationCallOrder[0]).toBeLessThan(
        repository.updateById.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
      );
      expect(repository.updateById.mock.invocationCallOrder[0]).toBeLessThan(
        repository.revokeSessionsReturningIds.mock.invocationCallOrder[0] ??
          Number.MAX_SAFE_INTEGER,
      );
      expect(revokeCache).toHaveBeenCalledWith(['s1', 's2']);
      expect(requirePasswordChange).toHaveBeenCalledWith([mockUser.id]);
      expect(rabbitMQ.publish).toHaveBeenCalledTimes(1);
      expect(repository.revokeSessionsReturningIds.mock.invocationCallOrder[0]).toBeLessThan(
        rabbitMQ.publish?.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
      );
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.USER_TEMPORARY_PASSWORD_ISSUED,
        expect.objectContaining({
          userId: mockUser.id,
          issuedBy: 'actor-2',
          timestamp: expect.any(String),
        }),
      );
    });
  });

  describe('findById', () => {
    it('returns SafeUser when found', async () => {
      repository.findById.mockResolvedValue(mockUser);
      const result = await service.findById('user-1');
      expect(result.id).toBe('user-1');
      expect((result as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
      expect(result.firstName).toBeNull();
      expect(result.lastName).toBeNull();
      expect(result.phone).toBeNull();
    });

    it('throws EntityNotFoundException when not found', async () => {
      repository.findById.mockResolvedValue(null);
      await expect(service.findById('nope')).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('findAll', () => {
    it('paginates results and computes totalPages', async () => {
      repository.findAll.mockResolvedValue({ users: [mockUser], total: 25 });
      const result = await service.findAll({
        page: 2,
        limit: 10,
        search: 'foo',
        role: UserRole.OPERATOR,
        status: UserStatus.ACTIVE,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      } as never);
      expect(result.meta.total).toBe(25);
      expect(result.meta.page).toBe(2);
      expect(result.meta.totalPages).toBe(3);
      expect(repository.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 10, take: 10 }),
      );
    });
  });

  describe('assertSuperAdminActor', () => {
    it('accepts only the immutable seeded super administrator', async () => {
      repository.findById.mockResolvedValue({ ...mockUser, isSuperAdmin: true });

      await expect(service.assertSuperAdminActor('super-admin')).resolves.toBeUndefined();
    });

    it('rejects an ordinary administrator', async () => {
      repository.findById.mockResolvedValue({ ...mockUser, role: UserRole.ADMIN });

      await expect(service.assertSuperAdminActor('admin-1')).rejects.toMatchObject({
        code: 'SUPER_ADMIN_REQUIRED',
      });
    });
  });

  describe('sessions screens (ADR-204)', () => {
    it('getSessionTarget returns id, role and username, and 404s for an unknown user', async () => {
      repository.findById.mockResolvedValue(mockUser);
      await expect(service.getSessionTarget('user-1')).resolves.toEqual({
        id: mockUser.id,
        role: mockUser.role,
        username: mockUser.username,
      });

      repository.findById.mockResolvedValue(null);
      await expect(service.getSessionTarget('nope')).rejects.toThrow(EntityNotFoundException);
    });

    it('lets an administrator manage an ordinary user sessions? only the super administrator may touch another administrator', async () => {
      actorIsSuperAdmin(repository, adminRow);
      await expect(
        service.assertSessionsManageable('admin-2', SUPER_ADMIN_ID),
      ).resolves.toBeUndefined();

      repository.findById.mockImplementation((id: string) =>
        Promise.resolve(
          id === 'admin-9' ? { ...mockUser, id: 'admin-9', role: UserRole.ADMIN } : adminRow,
        ),
      );
      await expect(service.assertSessionsManageable('admin-2', 'admin-9')).rejects.toMatchObject({
        code: 'SUPER_ADMIN_REQUIRED',
      });
    });

    it('an ordinary administrator may manage an ordinary user', async () => {
      repository.findById.mockImplementation((id: string) =>
        Promise.resolve(
          id === 'admin-9' ? { ...mockUser, id: 'admin-9', role: UserRole.ADMIN } : mockUser,
        ),
      );

      await expect(service.assertSessionsManageable('user-1', 'admin-9')).resolves.toBeUndefined();
    });

    it('nobody but the super administrator himself can manage the super administrator sessions', async () => {
      repository.findById.mockImplementation((id: string) =>
        Promise.resolve(
          id === SUPER_ADMIN_ID
            ? superAdminRow
            : { ...mockUser, id: 'admin-9', role: UserRole.ADMIN },
        ),
      );

      await expect(
        service.assertSessionsManageable(SUPER_ADMIN_ID, 'admin-9'),
      ).rejects.toMatchObject({
        code: 'SUPER_ADMIN_IMMUTABLE',
      });
      // Their own logins are theirs to manage.
      await expect(
        service.assertSessionsManageable(SUPER_ADMIN_ID, SUPER_ADMIN_ID),
      ).resolves.toBeUndefined();
    });

    it('404s for an unknown target', async () => {
      repository.findById.mockResolvedValue(null);
      await expect(service.assertSessionsManageable('nope', 'admin-9')).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });

  describe('getSpeechPreferences', () => {
    it('returns only the saved voice', async () => {
      repository.findById.mockResolvedValue({ ...mockUser, ttsVoice: 'Puck' });
      await expect(service.getSpeechPreferences('user-1')).resolves.toEqual({ ttsVoice: 'Puck' });
    });

    it('returns null when no voice is saved', async () => {
      repository.findById.mockResolvedValue(mockUser);
      await expect(service.getSpeechPreferences('user-1')).resolves.toEqual({ ttsVoice: null });
    });

    it('404s for an unknown user', async () => {
      repository.findById.mockResolvedValue(null);
      await expect(service.getSpeechPreferences('nope')).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('getIdentity', () => {
    it('returns only the first and last name', async () => {
      repository.findById.mockResolvedValue({
        ...mockUser,
        firstName: 'Ada',
        lastName: 'Lovelace',
      });
      await expect(service.getIdentity('user-1')).resolves.toEqual({
        firstName: 'Ada',
        lastName: 'Lovelace',
      });
    });

    it('returns nulls when no name is saved', async () => {
      repository.findById.mockResolvedValue({ ...mockUser, firstName: null, lastName: undefined });
      await expect(service.getIdentity('user-1')).resolves.toEqual({
        firstName: null,
        lastName: null,
      });
    });

    it('404s for an unknown user', async () => {
      repository.findById.mockResolvedValue(null);
      await expect(service.getIdentity('nope')).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('public profiles', () => {
    it('maps active users to username and display name, deduping ids', async () => {
      repository.findActiveProfilesByIds.mockResolvedValue([
        { id: 'u1', username: 'ada', firstName: 'Ada', lastName: 'Lovelace' },
        { id: 'u2', username: 'bob', firstName: null, lastName: null },
      ]);
      await expect(service.getPublicProfiles(['u1', 'u2', 'u1'])).resolves.toEqual([
        { id: 'u1', username: 'ada', displayName: 'Ada Lovelace' },
        { id: 'u2', username: 'bob', displayName: 'bob' },
      ]);
      expect(repository.findActiveProfilesByIds).toHaveBeenCalledWith(['u1', 'u2']);
    });

    it('does not hit the database for an empty batch', async () => {
      await expect(service.getPublicProfiles([])).resolves.toEqual([]);
      expect(repository.findActiveProfilesByIds).not.toHaveBeenCalled();
    });

    it('resolves a username and 404s for unknown, inactive or malformed names', async () => {
      repository.findActiveProfileByUsername.mockResolvedValueOnce({
        id: 'u1',
        username: 'Ada',
        firstName: null,
        lastName: null,
      });
      await expect(service.getPublicProfileByUsername('ada')).resolves.toEqual({
        id: 'u1',
        username: 'Ada',
        displayName: 'Ada',
      });
      repository.findActiveProfileByUsername.mockResolvedValueOnce(null);
      await expect(service.getPublicProfileByUsername('ghost')).rejects.toThrow(
        EntityNotFoundException,
      );
      await expect(service.getPublicProfileByUsername('not valid!')).rejects.toThrow(
        EntityNotFoundException,
      );
      expect(repository.findActiveProfileByUsername).toHaveBeenCalledTimes(2);
    });
  });

  describe('updatePreferences', () => {
    it('throws when user not found', async () => {
      repository.findById.mockResolvedValue(null);
      await expect(
        service.updatePreferences('nope', { languagePreference: 'EN' as never }),
      ).rejects.toThrow(EntityNotFoundException);
    });

    it('returns SafeUser on success', async () => {
      repository.findById.mockResolvedValue(mockUser);
      repository.updatePreferences.mockResolvedValue({
        ...mockUser,
        languagePreference: 'FR' as const,
      });
      const result = await service.updatePreferences('user-1', {
        languagePreference: 'FR' as never,
      });
      expect(result.languagePreference).toBe('FR');
    });

    it('refuses MANUAL currency mode with nothing to display', async () => {
      // Checked against the MERGED state, not the payload: a request can switch
      // to MANUAL without naming a currency because one is already stored.
      repository.findById.mockResolvedValue(mockUser);
      await expect(
        service.updatePreferences('user-1', {
          currencyPreferenceMode: 'MANUAL' as never,
        }),
      ).rejects.toMatchObject({ code: 'CURRENCY_PREFERENCE_INCOMPLETE' });
      expect(repository.updatePreferences).not.toHaveBeenCalled();
    });

    it('allows MANUAL when a currency is already stored', async () => {
      repository.findById.mockResolvedValue({ ...mockUser, preferredCurrencyCode: 'EGP' });
      repository.updatePreferences.mockResolvedValue({
        ...mockUser,
        currencyPreferenceMode: 'MANUAL' as const,
        preferredCurrencyCode: 'EGP',
      });
      const result = await service.updatePreferences('user-1', {
        currencyPreferenceMode: 'MANUAL' as never,
      });
      expect(result.currencyPreferenceMode).toBe('MANUAL');
    });

    it('refuses to clear the currency out from under MANUAL mode', async () => {
      repository.findById.mockResolvedValue({
        ...mockUser,
        currencyPreferenceMode: 'MANUAL' as const,
        preferredCurrencyCode: 'EGP',
      });
      await expect(
        service.updatePreferences('user-1', {
          preferredCurrencyCode: null as never,
        }),
      ).rejects.toMatchObject({ code: 'CURRENCY_PREFERENCE_INCOMPLETE' });
    });

    it('keeps the stored choice when switching back to AUTO', async () => {
      // Toggling AUTO on must not silently forget what the user picked.
      repository.findById.mockResolvedValue({
        ...mockUser,
        currencyPreferenceMode: 'MANUAL' as const,
        preferredCurrencyCode: 'EGP',
      });
      repository.updatePreferences.mockResolvedValue({
        ...mockUser,
        currencyPreferenceMode: 'AUTO' as const,
        preferredCurrencyCode: 'EGP',
      });
      const result = await service.updatePreferences('user-1', {
        currencyPreferenceMode: 'AUTO' as never,
      });
      expect(result.preferredCurrencyCode).toBe('EGP');
      expect((repository.updatePreferences.mock.calls[0] as unknown[])[1]).not.toHaveProperty(
        'preferredCurrencyCode',
      );
    });

    it('persists creditFallbackMode and returns it (ADR-161)', async () => {
      repository.findById.mockResolvedValue(mockUser);
      repository.updatePreferences.mockResolvedValue({
        ...mockUser,
        creditFallbackMode: CreditFallbackMode.STOP,
      });
      const result = await service.updatePreferences('user-1', {
        creditFallbackMode: CreditFallbackMode.STOP,
      });
      expect(repository.updatePreferences).toHaveBeenCalledWith('user-1', {
        creditFallbackMode: CreditFallbackMode.STOP,
      });
      expect(result.creditFallbackMode).toBe(CreditFallbackMode.STOP);
    });

    it('does not send creditFallbackMode when the request omits it', async () => {
      repository.findById.mockResolvedValue(mockUser);
      repository.updatePreferences.mockResolvedValue(mockUser);
      const result = await service.updatePreferences('user-1', {
        languagePreference: 'EN' as never,
      });
      expect((repository.updatePreferences.mock.calls[0] as unknown[])[1]).not.toHaveProperty(
        'creditFallbackMode',
      );
      expect(result.creditFallbackMode).toBe(CreditFallbackMode.FALLBACK);
    });
  });

  describe('changePassword', () => {
    it('throws when user not found', async () => {
      repository.findById.mockResolvedValue(null);
      await expect(
        service.changePassword('nope', { currentPassword: 'x', newPassword: 'StrongPass1' }, 's-1'),
      ).rejects.toThrow(EntityNotFoundException);
    });

    it('closes every OTHER login and publishes the ids, but keeps the device that changed it', async () => {
      repository.findById.mockResolvedValue(mockUser);
      repository.updateById.mockResolvedValue(mockUser);
      // The current password matches the stored hash; the new one does not.
      vi.mocked(verifyPassword).mockImplementation(async (_hash, password) =>
        password.startsWith('Current'),
      );

      await service.changePassword(
        'user-1',
        { currentPassword: 'CurrentPass1!', newPassword: 'BrandNewPass9!' },
        'session-in-use',
      );

      expect(repository.revokeOtherSessionsReturningIds).toHaveBeenCalledWith(
        'user-1',
        'session-in-use',
        'PASSWORD_CHANGED',
      );
      expect(repository.revokeSessionsReturningIds).not.toHaveBeenCalled();
      expect(revokeCache).toHaveBeenCalledWith(['s-other']);
      // The token in use still carries the claim: this is what lets it work at once (ADR-265).
      expect(passwordChangeCompleted).toHaveBeenCalledWith('user-1', 'session-in-use');
    });

    it('closes nothing when the current password is wrong', async () => {
      repository.findById.mockResolvedValue(mockUser);
      vi.mocked(verifyPassword).mockResolvedValue(false);
      await expect(
        service.changePassword(
          'user-1',
          { currentPassword: 'not-it', newPassword: 'BrandNewPass9!' },
          'session-in-use',
        ),
      ).rejects.toMatchObject({ code: 'INVALID_CURRENT_PASSWORD' });
      expect(repository.updateById).not.toHaveBeenCalled();
      expect(repository.revokeOtherSessionsReturningIds).not.toHaveBeenCalled();
      expect(revokeCache).not.toHaveBeenCalled();
    });

    it.each([
      ['a forced change', true],
      ['a normal change', false],
    ])('refuses the same password again on %s', async (_name, mustChangePassword) => {
      repository.findById.mockResolvedValue({ ...mockUser, mustChangePassword });
      vi.mocked(verifyPassword).mockImplementation(
        async (_hash, password) => password === 'CurrentPass1!',
      );

      await expect(
        service.changePassword(
          'user-1',
          { currentPassword: 'CurrentPass1!', newPassword: 'CurrentPass1!' },
          'session-in-use',
        ),
      ).rejects.toMatchObject({ code: 'SAME_PASSWORD_ERROR' });
      // Compared against the stored hash by the hashing utility, not as strings.
      expect(verifyPassword).toHaveBeenLastCalledWith(mockUser.passwordHash, 'CurrentPass1!');
      expect(repository.updateById).not.toHaveBeenCalled();
      expect(repository.revokeOtherSessionsReturningIds).not.toHaveBeenCalled();
    });

    it('throws when current password is wrong', async () => {
      repository.findById.mockResolvedValue({
        ...mockUser,
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$invalid$invalid',
      });
      await expect(
        service.changePassword(
          'user-1',
          {
            currentPassword: 'wrong',
            newPassword: 'StrongPass1',
          },
          's-1',
        ),
      ).rejects.toThrow();
    });
  });

  describe('activatePendingUser', () => {
    const pendingUser = { ...mockUser, status: UserStatus.PENDING, emailVerifiedAt: null };

    it('sets ACTIVE and the verification timestamp in one transaction, and burns the token', async () => {
      repository.findById.mockResolvedValue(pendingUser);
      repository.activateAndVerify.mockResolvedValue({
        ...pendingUser,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      });

      const result = await service.activatePendingUser('user-1', 'admin-1');

      expect(repository.activateAndVerify).toHaveBeenCalledWith('user-1', expect.any(Date));
      expect(result.status).toBe(UserStatus.ACTIVE);
      expect(result.emailVerifiedAt).not.toBeNull();
    });

    it('publishes USER_ACTIVATED, not USER_CREATED', async () => {
      repository.findById.mockResolvedValue(pendingUser);
      repository.activateAndVerify.mockResolvedValue({ ...pendingUser, status: UserStatus.ACTIVE });

      await service.activatePendingUser('user-1', 'admin-1');

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.USER_ACTIVATED,
        expect.objectContaining({
          userId: 'user-1',
          activatedBy: 'admin-1',
          previousStatus: UserStatus.PENDING,
        }),
      );
    });

    it('refuses an account that is not pending, and writes nothing', async () => {
      // Activating is not reactivating: a SUSPENDED account has already verified
      // its address and needs the suspension lifted instead.
      repository.findById.mockResolvedValue({ ...mockUser, status: UserStatus.SUSPENDED });

      await expect(service.activatePendingUser('user-1', 'admin-1')).rejects.toMatchObject({
        code: 'USER_NOT_PENDING',
      });
      expect(repository.activateAndVerify).not.toHaveBeenCalled();
    });

    it('returns 404 for an unknown target', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(service.activatePendingUser('nope', 'admin-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('refuses a non-super administrator activating a pending ADMIN', async () => {
      repository.findById.mockResolvedValue({
        ...pendingUser,
        role: UserRole.ADMIN,
        id: 'admin-3',
      });

      await expect(service.activatePendingUser('admin-3', 'admin-2')).rejects.toMatchObject({
        code: 'SUPER_ADMIN_REQUIRED',
      });
      expect(repository.activateAndVerify).not.toHaveBeenCalled();
    });
  });

  describe('super-administrator authority', () => {
    it('refuses a non-super administrator promoting themselves through PATCH /users/:id', async () => {
      // The hole that made every other protection decorative: changeRole was
      // gated, updateUser accepted the same field and was not.
      repository.findById.mockImplementation((id: string) =>
        Promise.resolve(id === 'admin-2' ? adminRow : mockUser),
      );

      await expect(
        service.updateUser('admin-2', { role: UserRole.ADMIN }, 'admin-2'),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });
      expect(repository.updateById).not.toHaveBeenCalled();
      expect(userRoles.changeRole).not.toHaveBeenCalled();
    });

    it('lets the super administrator promote someone through PATCH /users/:id', async () => {
      actorIsSuperAdmin(repository, mockUser);
      repository.findByUsername.mockResolvedValue(null);
      userRoles.changeRole.mockResolvedValue({
        user: { ...mockUser, role: UserRole.ADMIN },
        changed: false,
      });

      await service.updateUser('user-1', { role: UserRole.ADMIN }, SUPER_ADMIN_ID);

      expect(userRoles.changeRole).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', selection: { role: UserRole.ADMIN } }),
      );
      // The role never goes through the plain column write, which cannot move role_id.
      expect(repository.updateById).not.toHaveBeenCalled();
    });

    it('refuses a non-super administrator creating another administrator', async () => {
      repository.findById.mockResolvedValue(adminRow);

      await expect(
        service.create(
          {
            email: 'peer@b.c',
            username: 'peer',
            password: 'StrongPass1!',
            role: UserRole.ADMIN,
          } as never,
          'admin-2',
        ),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_REQUIRED' });
      expect(userRoles.createWithRole).not.toHaveBeenCalled();
    });

    it('refuses a non-super administrator deactivating another administrator', async () => {
      repository.findById.mockImplementation((id: string) =>
        Promise.resolve(id === 'admin-2' ? adminRow : adminRow),
      );

      await expect(service.deactivateUser('admin-3', 'admin-2')).rejects.toMatchObject({
        code: 'SUPER_ADMIN_REQUIRED',
      });
      expect(repository.updateById).not.toHaveBeenCalled();
    });

    it('still lets an ordinary administrator deactivate an ordinary user', async () => {
      repository.findById.mockResolvedValue(mockUser);
      repository.updateById.mockResolvedValue({ ...mockUser, status: UserStatus.SUSPENDED });

      await service.deactivateUser('user-1', 'admin-2');

      expect(repository.updateById).toHaveBeenCalledWith('user-1', {
        status: UserStatus.SUSPENDED,
      });
    });

    it('refuses another administrator editing the super administrator', async () => {
      repository.findById.mockResolvedValue(superAdminRow);

      await expect(
        service.updateUser(SUPER_ADMIN_ID, { firstName: 'Nope' }, 'admin-2'),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_IMMUTABLE' });
      expect(repository.updateById).not.toHaveBeenCalled();
    });

    it('lets the super administrator edit their own profile', async () => {
      repository.findById.mockResolvedValue(superAdminRow);
      repository.findByUsername.mockResolvedValue(null);
      repository.updateById.mockResolvedValue({ ...superAdminRow, firstName: 'Ada' });

      const result = await service.updateUser(SUPER_ADMIN_ID, { firstName: 'Ada' }, SUPER_ADMIN_ID);

      expect(result.firstName).toBe('Ada');
    });

    it('refuses the super administrator changing their own status, and writes nothing', async () => {
      repository.findById.mockResolvedValue(superAdminRow);

      await expect(
        service.updateUser(SUPER_ADMIN_ID, { status: UserStatus.SUSPENDED }, SUPER_ADMIN_ID),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_SELF_LOCKED' });
      expect(repository.updateById).not.toHaveBeenCalled();
    });

    it('refuses the super administrator deleting their own account', async () => {
      (verifyPassword as Mock).mockResolvedValue(true);
      repository.findById.mockResolvedValue(superAdminRow);

      await expect(
        service.deleteOwnAccount(SUPER_ADMIN_ID, { currentPassword: 'x' } as never),
      ).rejects.toMatchObject({ code: 'SUPER_ADMIN_SELF_LOCKED' });
      expect(repository.deleteById).not.toHaveBeenCalled();
    });

    it('returns 404 rather than 403 for an unknown target — absence is not a refusal', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(service.updateUser('nope', { firstName: 'x' }, 'admin-2')).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });
});

describe('Password Policy', () => {
  it('should accept a valid password', () => {
    const result = validatePasswordStrength('StrongPass1');
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('should reject password shorter than 8 characters', () => {
    const result = validatePasswordStrength('Ab1');
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Password must be at least 8 characters');
  });

  it('should reject password longer than 128 characters', () => {
    const longPass = `Aa1${'a'.repeat(126)}`;
    const result = validatePasswordStrength(longPass);
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Password must be at most 128 characters');
  });

  it('should reject password without uppercase letter', () => {
    const result = validatePasswordStrength('lowercase1');
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Password must contain an uppercase letter');
  });

  it('should reject password without lowercase letter', () => {
    const result = validatePasswordStrength('UPPERCASE1');
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Password must contain a lowercase letter');
  });

  it('should reject password without number', () => {
    const result = validatePasswordStrength('NoNumberHere');
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Password must contain a number');
  });

  it('should return multiple errors for very weak password', () => {
    const result = validatePasswordStrength('abc');
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(1);
  });
});
