import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { UsersRepository } from '../repositories/users.repository';
import { UserDeletionOutboxRepository } from '../repositories/user-deletion-outbox.repository';
import { hashPassword, verifyPassword } from '@common/utilities';
import { CreateUserDto } from '../dto/create-user.dto';
import { type ChangePasswordDto } from '../dto/change-password.dto';
import { type UpdateUserDto } from '../dto/update-user.dto';
import { type UpdatePreferencesDto } from '../dto/update-preferences.dto';
import { type ListUsersQueryDto } from '../dto/list-users-query.dto';
import { type DeleteOwnAccountDto, type UpdateOwnProfileDto } from '../dto/account-profile.dto';
import {
  BusinessException,
  DuplicateEntityException,
  EntityNotFoundException,
} from '../../../common/errors';
import { type PaginatedResult } from '../../../common/types';
import { UserRole, UserStatus } from '../../../common/enums';
import { SuperAdminMutationScope } from '../../../common/enums/super-admin-mutation-scope.enum';
import { USER_NOT_PENDING_CODE } from '../../../common/constants/user-status.constants';
import {
  SUPER_ADMIN_IMMUTABLE_CODE,
  SUPER_ADMIN_IMMUTABLE_MESSAGE,
  SUPER_ADMIN_REFUSED_ACTOR_ACTION,
  SUPER_ADMIN_REFUSED_SELF_ACTION,
  SUPER_ADMIN_REFUSED_TARGET_ACTION,
  SUPER_ADMIN_REQUIRED_CODE,
  SUPER_ADMIN_REQUIRED_MESSAGE,
  SUPER_ADMIN_SELF_LOCKED_CODE,
  SUPER_ADMIN_SELF_LOCKED_MESSAGE,
} from '../../../common/constants/super-admin.constants';
import { CurrencyPreferenceMode, type User } from '../../../generated/prisma';
import {
  type AdminUser,
  type PresenceSummary,
  type PublicProfile,
  type SafeUser,
  type UserIdentity,
  type UserSpeechPreferences,
} from '../types/users.types';
import { toPublicProfile } from '../service.utilities/public-profile.utility';
import { publicProfileUsernameSchema } from '../dto/public-profiles.dto';
import { toSafeUser } from '../service.utilities/to-safe-user.utility';
import { toAdminUser } from '../service.utilities/to-admin-user.utility';
import { validatePasswordStrength } from '../service.utilities/password-policy.utility';
import { resolveSuperAdminMutability } from '../service.utilities/super-admin-mutability.utility';
import { randomBytes } from 'node:crypto';
import { AuthEmailAdapter } from '../../auth/adapters/auth-email.adapter';
import { SessionRevocationCacheService } from '../../auth/services/session-revocation-cache.service';
import { SessionTerminationReason } from '../../sessions/enums/session-termination-reason.enum';
import { PlansRepository } from '../../plans/repositories/plans.repository';
import { UserRoleRepository } from '../repositories/user-role.repository';
import { resolveAssignedRole, toRoleSelection } from '../service.utilities/role-selection.utility';
import {
  type AssignedRole,
  type RoleChangeInput,
  type RoleDecisionFacts,
  type RoleSelection,
} from '../types/user-role.types';
import { RbacAuditChange } from '../../roles/enums/rbac-audit-change.enum';
import { RbacAuditService } from '../../roles/services/rbac-audit.service';
import { isAdminClassRole } from '../../roles/utilities/admin-class-permission.utility';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly rabbitMQService: RabbitMQService,
    private readonly authEmailAdapter: AuthEmailAdapter,
    private readonly plansRepository: PlansRepository,
    @Inject(UserDeletionOutboxRepository)
    private readonly userDeletionOutbox: Pick<UserDeletionOutboxRepository, 'deleteAccount'>,
    private readonly revocationCache: SessionRevocationCacheService,
    private readonly userRoles: UserRoleRepository,
    private readonly rbacAudit: RbacAuditService,
  ) {}

  async create(dto: CreateUserDto, actorId: string): Promise<AdminUser> {
    const selection = toRoleSelection(dto) ?? { role: UserRole.VIEWER };
    this.logger.log(
      `create: creating user role=${selection.role ?? selection.roleId} by actor ${actorId}`,
    );
    // Minting an administrator is an administrator-class mutation even though no
    // existing row is touched: without this gate any holder of ADMIN_USERS_MANAGE
    // could create a peer administrator, which is the same escalation that
    // changeRole already refuses.
    // A role picked by id is judged on its permissions inside the write, under its lock.
    await this.assertSuperAdminActorForAdminMutation(actorId, selection.role === UserRole.ADMIN);
    const passwordResult = validatePasswordStrength(dto.password);
    if (!passwordResult.valid) {
      throw new BusinessException(
        passwordResult.errors.join('; '),
        'WEAK_PASSWORD',
        HttpStatus.BAD_REQUEST,
      );
    }

    const existingByEmail = await this.usersRepository.findByEmail(dto.email);
    if (existingByEmail) {
      throw new DuplicateEntityException('User', 'email');
    }

    const existingByUsername = await this.usersRepository.findByUsername(dto.username);
    if (existingByUsername) {
      throw new DuplicateEntityException('User', 'username');
    }

    const passwordHash = await hashPassword(dto.password);

    // An administrator vouching for an address is the verification. Creating the
    // row PENDING with emailVerifiedAt null — which is what this did before —
    // stranded the account behind an email wall it was never sent a link for,
    // and login hard-blocks anything that is not ACTIVE.
    const user = await this.createAccount(dto, passwordHash, selection, actorId);

    await this.assignSignupPlan(user.id);
    await this.revocationCache.requirePasswordChange([user.id]);

    this.logger.log(`create: created user ${user.id}`);
    await this.rabbitMQService.publish(EventPattern.USER_CREATED, {
      userId: user.id,
      email: user.email,
      role: user.role,
      timestamp: new Date().toISOString(),
    });

    return toAdminUser(user);
  }

  /** The row, with both role columns, and its audit entry. */
  private async createAccount(
    dto: CreateUserDto,
    passwordHash: string,
    selection: RoleSelection,
    actorId: string,
  ): Promise<User> {
    const { user, after } = await this.userRoles.createWithRole({
      data: {
        email: dto.email,
        username: dto.username,
        passwordHash,
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        // The creating administrator knows this password. Forcing the rotation
        // stops an administrator-known credential from becoming the standing one.
        mustChangePassword: true,
      },
      selection,
      decide: (facts) => this.decideRole(selection, actorId, facts),
    });
    await this.rbacAudit.recordRoleAssignment({
      actorUserId: actorId,
      targetUserId: user.id,
      change: RbacAuditChange.USER_CREATED,
      before: null,
      after,
    });
    return user;
  }

  async findById(id: string): Promise<SafeUser> {
    const user = await this.usersRepository.findById(id);
    if (!user) {
      throw new EntityNotFoundException('User', id);
    }
    return toSafeUser(user);
  }

  /** Admin read of one account: the SafeUser plus registration origin, presence and ban state. */
  async findAdminById(id: string): Promise<AdminUser> {
    const user = await this.usersRepository.findByIdWithPresence(id);
    if (!user) {
      throw new EntityNotFoundException('User', id);
    }
    return toAdminUser(user);
  }

  /** Online-now, active-in-24h and banned-now counts for the admin users page. */
  async getPresenceSummary(): Promise<PresenceSummary> {
    return this.usersRepository.countPresence(new Date());
  }

  async findAll(query: ListUsersQueryDto): Promise<PaginatedResult<AdminUser>> {
    const now = new Date();
    const skip = (query.page - 1) * query.limit;
    const { users, total } = await this.usersRepository.findAll({
      skip,
      take: query.limit,
      filters: {
        search: query.search,
        role: query.role,
        status: query.status,
        planId: query.planId,
        verification: query.verification,
        presence: query.presence,
        client: query.client,
        banned: query.banned,
      },
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });

    return {
      data: users.map((user) => toAdminUser(user, now)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async updateUser(id: string, dto: UpdateUserDto, actorId: string): Promise<AdminUser> {
    this.logger.log(`updateUser: updating user ${id} by actor ${actorId}`);
    const user = await this.usersRepository.findById(id);
    if (!user) {
      throw new EntityNotFoundException('User', id);
    }

    const selection = toRoleSelection(dto);
    await this.assertUpdateAllowed(user, dto, actorId);

    if (dto.username && dto.username !== user.username) {
      const existing = await this.usersRepository.findByUsername(dto.username);
      if (existing) {
        throw new DuplicateEntityException('User', 'username');
      }
    }

    const profile = {
      username: dto.username,
      firstName: dto.firstName,
      lastName: dto.lastName,
      phone: dto.phone,
      status: dto.status,
    };
    const updated = selection
      ? await this.applyRoleChange(id, selection, actorId, profile)
      : await this.usersRepository.updateById(id, profile);
    await this.cutOffWhenNotActive(user, dto.status, actorId);

    // Was USER_CREATED with an actorId field, which satisfies no payload type
    // and which nothing subscribes to — an update is not a creation.
    void this.rabbitMQService.publish(EventPattern.USER_UPDATED, {
      userId: updated.id,
      updatedBy: actorId,
      timestamp: new Date().toISOString(),
    });

    return toAdminUser(updated);
  }

  /**
   * A status other than ACTIVE set through PATCH cuts the account off like DELETE does: every
   * session closes and the ids are published, so the access tokens die now (ADR-112).
   */
  private async cutOffWhenNotActive(
    before: User,
    status: UpdateUserDto['status'],
    actorId: string,
  ): Promise<void> {
    if (status === undefined || status === UserStatus.ACTIVE) return;
    await this.closeSessions(before.id, SessionTerminationReason.ACCOUNT_DEACTIVATED);
    if (status !== UserStatus.SUSPENDED || before.status === UserStatus.SUSPENDED) return;
    await this.rabbitMQService.publish(EventPattern.USER_DEACTIVATED, {
      userId: before.id,
      deactivatedBy: actorId,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * This endpoint carries three different classes of change behind one body. Each is asserted
   * against its own scope: the super administrator may rename themselves here, but role and status
   * stay locked even for them, and a non-super administrator may not reach role or status on any
   * administrator at all, which was the hole that made every other protection decorative.
   */
  private async assertUpdateAllowed(
    user: User,
    dto: UpdateUserDto,
    actorId: string,
  ): Promise<void> {
    const changesRole = toRoleSelection(dto) !== null;
    const changesStatus = dto.status !== undefined;
    this.assertMutable(user, actorId, SuperAdminMutationScope.PROFILE);
    if (changesRole) {
      this.assertMutable(user, actorId, SuperAdminMutationScope.ROLE);
    }
    if (changesStatus) {
      this.assertMutable(user, actorId, SuperAdminMutationScope.STATUS);
    }
    if (!changesRole && !changesStatus) return;
    await (dto.role === UserRole.ADMIN
      ? this.assertSuperAdminActor(actorId)
      : this.assertSuperAdminForAdminTarget(user, actorId));
  }

  /**
   * Cutting off or re-keying an account that holds administrator authority needs the super
   * administrator: the ADMIN enum, or a custom role with any admin-class permission.
   */
  async assertSuperAdminForAdminTarget(user: User, actorId: string): Promise<void> {
    await this.assertSuperAdminActorForAdminMutation(actorId, await this.isAdminClassAccount(user));
  }

  private async isAdminClassAccount(user: User): Promise<boolean> {
    if (user.role === UserRole.ADMIN) return true;
    // No role id means the USER system role: there is no custom role to judge.
    return user.roleId === null
      ? false
      : isAdminClassRole(await this.userRoles.describeAccount(user.role as UserRole, user.roleId));
  }

  async updateOwnProfile(
    userId: string,
    dto: UpdateOwnProfileDto,
    sessionId: string,
  ): Promise<SafeUser> {
    const user = await this.requireUserWithValidPassword(userId, dto.currentPassword);
    await this.ensureProfileFieldsAvailable(user.username, dto);
    const updated = await this.usersRepository.updateById(userId, {
      username: dto.username,
      firstName: dto.firstName,
      lastName: dto.lastName,
      phone: dto.phone,
    });

    // Only a username change alters how the account is identified, so only that
    // warrants tearing down sessions, and the caller's own session is spared:
    // renaming yourself is not a credential change, and signing the user out of
    // the tab they are editing in made an ordinary rename feel like a lockout.
    const usernameChanged = dto.username !== undefined && dto.username !== user.username;
    if (usernameChanged) {
      await this.closeOtherSessions(userId, sessionId, SessionTerminationReason.ACCOUNT_CHANGED);
    }
    this.logger.log(
      `updateOwnProfile: updated user ${userId}${usernameChanged ? ' and revoked other sessions' : ''}`,
    );
    return toSafeUser(updated);
  }

  async deleteOwnAccount(userId: string, dto: DeleteOwnAccountDto): Promise<void> {
    const user = await this.requireUserWithValidPassword(userId, dto.currentPassword);
    // Self-deletion stays refused even for the super administrator: the partial
    // unique index guarantees at most one, and nothing re-creates it except a
    // fresh seed against an empty admin table.
    this.assertMutable(user, userId, SuperAdminMutationScope.DELETE);
    // The access token in use is still signed and unexpired: publish the closed ids (ADR-112).
    await this.revocationCache.revoke(await this.userDeletionOutbox.deleteAccount(userId));
    this.logger.log('deleteOwnAccount: account deletion committed with propagation event');
  }

  async deactivateUser(id: string, actorId: string): Promise<AdminUser> {
    this.logger.log(`deactivateUser: deactivating user ${id} by actor ${actorId}`);
    const user = await this.usersRepository.findById(id);
    if (!user) {
      throw new EntityNotFoundException('User', id);
    }
    this.assertMutable(user, actorId, SuperAdminMutationScope.STATUS);
    await this.assertSuperAdminForAdminTarget(user, actorId);

    const updated = await this.usersRepository.updateById(id, {
      status: UserStatus.SUSPENDED,
    });

    await this.closeSessions(id, SessionTerminationReason.ACCOUNT_DEACTIVATED);

    await this.rabbitMQService.publish(EventPattern.USER_DEACTIVATED, {
      userId: id,
      deactivatedBy: actorId,
      timestamp: new Date().toISOString(),
    });

    return toAdminUser(updated);
  }

  async reactivateUser(id: string, actorId: string): Promise<AdminUser> {
    this.logger.log(`reactivateUser: reactivating user ${id} by actor ${actorId}`);
    const user = await this.usersRepository.findById(id);
    if (!user) {
      throw new EntityNotFoundException('User', id);
    }
    this.assertMutable(user, actorId, SuperAdminMutationScope.STATUS);
    await this.assertSuperAdminForAdminTarget(user, actorId);

    const updated = await this.usersRepository.updateById(id, {
      status: UserStatus.ACTIVE,
    });

    void this.rabbitMQService.publish(EventPattern.USER_REACTIVATED, {
      userId: id,
      reactivatedBy: actorId,
      timestamp: new Date().toISOString(),
    });

    return toAdminUser(updated);
  }

  /**
   * Clears a PENDING account's email wall by administrator decision.
   *
   * Separate from `reactivateUser`, which lifts a suspension. The two look alike
   * in the table and are different security events: this one asserts that an
   * administrator vouched for the address, so it sets `emailVerifiedAt` and
   * burns the outstanding verification token as well as the status. Reusing
   * reactivate for it — which is what the generic update endpoint effectively
   * did — left the account ACTIVE but unverified, with its emailed link still
   * live.
   */
  async activatePendingUser(id: string, actorId: string): Promise<AdminUser> {
    this.logger.log(`activatePendingUser: activating user ${id} by actor ${actorId}`);
    const user = await this.usersRepository.findById(id);
    if (!user) {
      throw new EntityNotFoundException('User', id);
    }
    this.assertMutable(user, actorId, SuperAdminMutationScope.STATUS);
    await this.assertSuperAdminForAdminTarget(user, actorId);

    if (user.status !== UserStatus.PENDING) {
      throw new BusinessException(
        'Only a pending account can be activated',
        USER_NOT_PENDING_CODE,
        HttpStatus.CONFLICT,
      );
    }

    const updated = await this.usersRepository.activateAndVerify(id, new Date());

    await this.rabbitMQService.publish(EventPattern.USER_ACTIVATED, {
      userId: id,
      activatedBy: actorId,
      previousStatus: user.status,
      timestamp: new Date().toISOString(),
    });

    return toAdminUser(updated);
  }

  async updatePreferences(userId: string, dto: UpdatePreferencesDto): Promise<SafeUser> {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new EntityNotFoundException('User', userId);
    }

    // The invariant has to be checked against the RESULT, not the payload: a
    // request can switch to MANUAL without naming a currency because one is
    // already stored, and it can also clear the stored currency while leaving
    // the mode alone. Only the merged state says whether MANUAL ends up with
    // nothing to display.
    const resultingMode = dto.currencyPreferenceMode ?? user.currencyPreferenceMode;
    const resultingCurrency =
      dto.preferredCurrencyCode === undefined
        ? user.preferredCurrencyCode
        : dto.preferredCurrencyCode;
    if (resultingMode === CurrencyPreferenceMode.MANUAL && resultingCurrency === null) {
      throw new BusinessException(
        'Manual currency mode requires a preferred currency',
        'CURRENCY_PREFERENCE_INCOMPLETE',
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await this.usersRepository.updatePreferences(userId, dto);
    return toSafeUser(updated);
  }

  /** The read-aloud voice for chat-service (service-token route). 404 for an unknown user. */
  async getSpeechPreferences(userId: string): Promise<UserSpeechPreferences> {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new EntityNotFoundException('User', userId);
    }
    return { ttsVoice: user.ttsVoice };
  }

  /** The name audit-service snapshots onto a feedback ticket (service-token route). 404 for an unknown user. */
  async getIdentity(userId: string): Promise<UserIdentity> {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new EntityNotFoundException('User', userId);
    }
    return { firstName: user.firstName ?? null, lastName: user.lastName ?? null };
  }

  /** Public names for a page of authors. Absent (unknown or not active) ids are left out, never an error. */
  async getPublicProfiles(ids: readonly string[]): Promise<PublicProfile[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const users = await this.usersRepository.findActiveProfilesByIds(unique);
    return users.map(toPublicProfile);
  }

  /** Resolves one @mention. 404 for an unknown, malformed or non-active username. */
  async getPublicProfileByUsername(username: string): Promise<PublicProfile> {
    const parsed = publicProfileUsernameSchema.safeParse(username);
    const user = parsed.success
      ? await this.usersRepository.findActiveProfileByUsername(parsed.data)
      : null;
    if (!user) {
      throw new EntityNotFoundException('User', username);
    }
    return toPublicProfile(user);
  }

  /**
   * Changes the caller's own password. Every OTHER login is closed and its ids published: a session an
   * intruder holds must not survive the very action meant to shut them out. The device that changed it
   * keeps its session (the same rule as a rename), so the tab in use is not signed out mid-edit.
   */
  async changePassword(userId: string, dto: ChangePasswordDto, sessionId: string): Promise<void> {
    this.logger.log(`changePassword: changing password for user ${userId}`);
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new EntityNotFoundException('User', userId);
    }

    const isCurrentValid = await verifyPassword(user.passwordHash, dto.currentPassword);
    if (!isCurrentValid) {
      throw new BusinessException(
        'Current password is incorrect',
        'INVALID_CURRENT_PASSWORD',
        HttpStatus.BAD_REQUEST,
      );
    }

    const passwordResult = validatePasswordStrength(dto.newPassword);
    if (!passwordResult.valid) {
      throw new BusinessException(
        passwordResult.errors.join('; '),
        'WEAK_PASSWORD',
        HttpStatus.BAD_REQUEST,
      );
    }

    // Checked against the stored hash by argon2 (constant time). Without this a forced change
    // could "rotate" to the very password the administrator still knows.
    if (await verifyPassword(user.passwordHash, dto.newPassword)) {
      throw new BusinessException(
        'New password cannot be the same as the current password',
        'SAME_PASSWORD_ERROR',
        HttpStatus.BAD_REQUEST,
      );
    }

    const newHash = await hashPassword(dto.newPassword);
    await this.usersRepository.updateById(userId, {
      passwordHash: newHash,
      mustChangePassword: false,
    });
    // Database revocation first: a cache outage must not stand in its way.
    await this.closeOtherSessions(userId, sessionId, SessionTerminationReason.PASSWORD_CHANGED);
    await this.revocationCache.passwordChangeCompleted(userId, sessionId);
    this.logger.log(`changePassword: completed for user ${userId}`);
  }

  /** Close every open login of a user and publish the ids, so access tokens die now, not at expiry (ADR-112). */
  private async closeSessions(userId: string, reason: SessionTerminationReason): Promise<void> {
    await this.revocationCache.revoke(
      await this.usersRepository.revokeSessionsReturningIds(userId, reason),
    );
  }

  /** The same for every login but the one in use. */
  private async closeOtherSessions(
    userId: string,
    keepSessionId: string,
    reason: SessionTerminationReason,
  ): Promise<void> {
    await this.revocationCache.revoke(
      await this.usersRepository.revokeOtherSessionsReturningIds(userId, keepSessionId, reason),
    );
  }

  /**
   * The actor half of the invariant: does this caller hold super-administrator
   * authority at all?
   *
   * A database read rather than a token claim, deliberately. Adding
   * `isSuperAdmin` to the access token would leave every already-issued token
   * without it until expiry, so the claim would be absent exactly when it is
   * first needed.
   */
  async assertSuperAdminActor(actorId: string): Promise<void> {
    const actor = await this.usersRepository.findById(actorId);
    if (actor?.isSuperAdmin === true) return;

    this.logger.warn(`${SUPER_ADMIN_REFUSED_ACTOR_ACTION}: actor=${actorId}`);
    throw new BusinessException(
      SUPER_ADMIN_REQUIRED_MESSAGE,
      SUPER_ADMIN_REQUIRED_CODE,
      HttpStatus.FORBIDDEN,
    );
  }

  async changeRole(id: string, selection: RoleSelection, actorId: string): Promise<AdminUser> {
    this.logger.log(
      `changeRole: user ${id} to role=${selection.role ?? selection.roleId} by actor ${actorId}`,
    );
    const user = await this.usersRepository.findById(id);
    if (!user) {
      throw new EntityNotFoundException('User', id);
    }
    this.assertMutable(user, actorId, SuperAdminMutationScope.ROLE);
    await this.assertSuperAdminActorForAdminMutation(
      actorId,
      user.role === UserRole.ADMIN || selection.role === UserRole.ADMIN,
    );

    return toAdminUser(await this.applyRoleChange(id, selection, actorId, {}));
  }

  /**
   * The one path that moves an account's role. Both role columns and the session closure commit
   * together; the closed ids are then published, so every service refuses the old access token
   * (ADR-112). A token carries the role claim and its ADMIN bypass, so it must not outlive it.
   */
  private async applyRoleChange(
    userId: string,
    selection: RoleSelection,
    actorId: string,
    profile: RoleChangeInput['profile'],
  ): Promise<User> {
    const reason = SessionTerminationReason.ACCOUNT_CHANGED;
    const outcome = await this.userRoles.changeRole({
      userId,
      actorUserId: actorId,
      selection,
      profile,
      reason,
      decide: (facts) => this.decideRole(selection, actorId, facts),
    });
    if (!outcome) throw new EntityNotFoundException('User', userId);
    if (!outcome.changed) return outcome.user;

    // A refresh that raced the commit can have opened one more session; close it too.
    const raced = await this.usersRepository.revokeSessionsReturningIds(userId, reason);
    await this.revocationCache.revoke([...outcome.revokedSessionIds, ...raced]);
    await this.rbacAudit.recordRoleAssignment({
      actorUserId: actorId,
      targetUserId: userId,
      change: RbacAuditChange.USER_ROLE_CHANGED,
      before: outcome.before,
      after: outcome.after,
    });
    await this.rabbitMQService.publish(EventPattern.USER_ROLE_CHANGED, {
      userId,
      previousRole: outcome.before.role,
      newRole: outcome.after.role,
      changedBy: actorId,
      timestamp: new Date().toISOString(),
    });
    return outcome.user;
  }

  /**
   * Judged under the role locks. Giving admin authority, or taking it from someone who holds it,
   * needs the super administrator.
   */
  private async decideRole(
    selection: RoleSelection,
    actorId: string,
    { before, target }: RoleDecisionFacts,
  ): Promise<AssignedRole> {
    const after = resolveAssignedRole(selection, target);
    await this.assertSuperAdminActorForAdminMutation(
      actorId,
      isAdminClassRole(after) || (before !== null && isAdminClassRole(before)),
    );
    return after;
  }

  async issueTemporaryPassword(id: string, actorId: string): Promise<void> {
    const user = await this.usersRepository.findById(id);
    if (!user) throw new EntityNotFoundException('User', id);
    this.assertMutable(user, actorId, SuperAdminMutationScope.TEMPORARY_PASSWORD);
    await this.assertSuperAdminForAdminTarget(user, actorId);
    const temporaryPassword = `${randomBytes(12).toString('base64url')}!Aa1`;
    const passwordHash = await hashPassword(temporaryPassword);
    await this.authEmailAdapter.sendTemporaryPassword(
      { email: user.email, locale: user.languagePreference, firstName: user.firstName },
      temporaryPassword,
    );
    // Residual safe-direction failure: if updateById fails after the email is sent,
    // the emailed temporary password will not work, but the user's existing password
    // still works, so they are not locked out.
    await this.usersRepository.updateById(id, { passwordHash, mustChangePassword: true });
    await this.closeSessions(id, SessionTerminationReason.PASSWORD_CHANGED);
    await this.revocationCache.requirePasswordChange([id]);
    await this.rabbitMQService.publish(EventPattern.USER_TEMPORARY_PASSWORD_ISSUED, {
      userId: id,
      issuedBy: actorId,
      timestamp: new Date().toISOString(),
    });
  }

  private async requireUserWithValidPassword(userId: string, password: string): Promise<User> {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new EntityNotFoundException('User', userId);
    }
    if (!(await verifyPassword(user.passwordHash, password))) {
      throw new BusinessException(
        'Current password is incorrect',
        'INVALID_CURRENT_PASSWORD',
        HttpStatus.BAD_REQUEST,
      );
    }
    return user;
  }

  /** The target of a sessions screen: must exist. Reading is allowed to any administrator. */
  async getSessionTarget(
    targetId: string,
  ): Promise<{ id: string; role: string; username: string }> {
    const user = await this.usersRepository.findById(targetId);
    if (!user) throw new EntityNotFoundException('User', targetId);
    return { id: user.id, role: user.role, username: user.username };
  }

  /**
   * Ending or clearing another account's sessions follows the ban rules (ADR-204): the super
   * administrator is shielded from everyone else, and only the super administrator may act on
   * another administrator. Your own sessions are always yours to manage.
   */
  async assertSessionsManageable(targetId: string, actorId: string): Promise<void> {
    const user = await this.usersRepository.findById(targetId);
    if (!user) throw new EntityNotFoundException('User', targetId);
    this.assertMutable(user, actorId, SuperAdminMutationScope.SESSIONS);
    if (user.id === actorId) return;
    await this.assertSuperAdminForAdminTarget(user, actorId);
  }

  /**
   * Refuses a mutation whose TARGET is shielded from this actor.
   *
   * Repeated refusals are a security signal, so each one is logged with the
   * actor, the target and the scope rather than vanishing into a bare throw.
   */
  assertMutable(user: User, actorId: string, scope: SuperAdminMutationScope): void {
    const outcome = resolveSuperAdminMutability({
      target: { id: user.id, isSuperAdmin: user.isSuperAdmin },
      actorId,
      scope,
    });
    if (outcome.allowed) return;

    if (outcome.reason === 'IMMUTABLE_TO_OTHERS') {
      this.logger.warn(
        `${SUPER_ADMIN_REFUSED_TARGET_ACTION}: actor=${actorId} target=${user.id} scope=${scope}`,
      );
      throw new BusinessException(
        SUPER_ADMIN_IMMUTABLE_MESSAGE,
        SUPER_ADMIN_IMMUTABLE_CODE,
        HttpStatus.FORBIDDEN,
      );
    }

    this.logger.warn(
      `${SUPER_ADMIN_REFUSED_SELF_ACTION}: actor=${actorId} target=${user.id} scope=${scope}`,
    );
    throw new BusinessException(
      SUPER_ADMIN_SELF_LOCKED_MESSAGE,
      SUPER_ADMIN_SELF_LOCKED_CODE,
      HttpStatus.FORBIDDEN,
    );
  }

  /**
   * Refuses a mutation whose ACTOR lacks super-administrator authority.
   *
   * The other half of the invariant. Target protection alone is decorative: an
   * administrator who can promote themselves simply does that first, then acts.
   */
  async assertSuperAdminActorForAdminMutation(
    actorId: string,
    adminMutation: boolean,
  ): Promise<void> {
    if (!adminMutation) return;
    await this.assertSuperAdminActor(actorId);
  }

  /**
   * Grants the plan a new signup receives, mirroring self-registration.
   *
   * Non-fatal, exactly as in AuthManager.register: an account without a plan is
   * still a usable account, but normally the signup plan exists from seed.
   */
  private async assignSignupPlan(userId: string): Promise<void> {
    const signupPlan = await this.plansRepository.findDefault();
    if (!signupPlan) {
      this.logger.warn(`assignSignupPlan: no signup plan configured; user ${userId} has none`);
      return;
    }
    await (signupPlan.isTrial
      ? this.plansRepository.assignTrialPlanOnce(userId, signupPlan.id, undefined, new Date())
      : this.plansRepository.assignDefaultPlan(userId, signupPlan.id));
  }

  private async ensureProfileFieldsAvailable(
    currentUsername: string,
    dto: UpdateOwnProfileDto,
  ): Promise<void> {
    if (
      dto.username &&
      dto.username !== currentUsername &&
      (await this.usersRepository.findByUsername(dto.username))
    ) {
      throw new DuplicateEntityException('User', 'username');
    }
  }
}
