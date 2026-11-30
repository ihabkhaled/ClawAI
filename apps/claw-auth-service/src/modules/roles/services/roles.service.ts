import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Permission, UserRole } from '@claw/shared-types';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { type Role } from '../../../generated/prisma';
import { RolesRepository } from '../repositories/roles.repository';
import {
  type CreateRoleData,
  type RolePermissionWriteFacts,
  type RoleWithPermissions,
  type UpdateRoleData,
} from '../types/roles.types';
import { RbacAuditChange } from '../enums/rbac-audit-change.enum';
import { gainsAdminClassPermission } from '../utilities/admin-class-permission.utility';
import { RbacAuditService } from './rbac-audit.service';
import {
  SUPER_ADMIN_REFUSED_ACTOR_ACTION,
  SUPER_ADMIN_REQUIRED_CODE,
  SUPER_ADMIN_REQUIRED_MESSAGE,
} from '../../../common/constants/super-admin.constants';

@Injectable()
export class RolesService {
  private readonly logger = new Logger(RolesService.name);

  constructor(
    private readonly rolesRepository: RolesRepository,
    private readonly rbacAudit: RbacAuditService,
  ) {}

  async listRoles(): Promise<RoleWithPermissions[]> {
    const roles = await this.rolesRepository.findAll();
    return roles.map((role) => this.toView(role));
  }

  async getRole(id: string): Promise<RoleWithPermissions> {
    const role = await this.rolesRepository.findById(id);
    if (!role) {
      throw new EntityNotFoundException('Role', id);
    }
    return this.toView(role);
  }

  // Resolves the effective permission set for a role slug. Used by login,
  // /auth/me and the entitlements endpoint. Unknown/missing slug → no perms.
  async resolvePermissionsBySlug(slug: string): Promise<Permission[]> {
    const role = await this.rolesRepository.findBySlug(slug);
    if (!role) {
      this.logger.warn(`resolvePermissionsBySlug: no role for slug=${slug}`);
      return [];
    }
    return this.extractPermissions(role.permissions);
  }

  // Resolves permissions for a user. Prefers the DB roleId; falls back to the
  // legacy role enum mapped to a system-role slug (ADMIN→ADMIN, anything else
  // →USER) so pre-flagship users without a roleId still get sane permissions.
  async resolvePermissionsForUser(
    roleId: string | null,
    legacyRole: string,
  ): Promise<Permission[]> {
    if (roleId) {
      const role = await this.rolesRepository.findById(roleId);
      if (role) {
        return this.extractPermissions(role.permissions);
      }
    }
    const fallbackSlug = legacyRole === UserRole.ADMIN ? UserRole.ADMIN : UserRole.USER;
    return this.resolvePermissionsBySlug(fallbackSlug);
  }

  /**
   * Permissions for one authenticated request, from the account's row as it is NOW rather than the
   * token's role claim: a custom role is honoured, and a token issued before a demotion no longer
   * passes a permission check even if its revocation never reached Redis. An ADMIN keeps resolving
   * through the ADMIN system role.
   */
  async resolvePermissionsForRequest(userId: string): Promise<Permission[]> {
    const facts = await this.rolesRepository.findUserRoleFacts(userId);
    if (!facts) {
      return [];
    }
    return facts.role === UserRole.ADMIN
      ? this.resolvePermissionsBySlug(UserRole.ADMIN)
      : this.resolvePermissionsForUser(facts.roleId, facts.role);
  }

  // Returns the USER system role id, used as the default for registration.
  async getDefaultUserRoleId(): Promise<string | null> {
    const role = await this.rolesRepository.findBySlug(UserRole.USER);
    return role?.id ?? null;
  }

  async createRole(data: CreateRoleData, actorId: string): Promise<RoleWithPermissions> {
    const existing = await this.rolesRepository.findBySlug(data.slug);
    if (existing) {
      throw new BusinessException(
        'Role slug already exists',
        'ROLE_SLUG_TAKEN',
        HttpStatus.CONFLICT,
      );
    }
    this.logger.log(`createRole: slug=${data.slug} perms=${data.permissions.length}`);
    const view = this.toView(await this.rolesRepository.create(data));
    await this.rbacAudit.recordRolePermissions({
      actorUserId: actorId,
      roleId: view.id,
      roleSlug: view.slug,
      change: RbacAuditChange.ROLE_CREATED,
      before: [],
      after: view.permissions,
      affectedUserCount: 0,
    });
    return view;
  }

  async updateRole(id: string, data: UpdateRoleData): Promise<RoleWithPermissions> {
    await this.getRole(id);
    const updated = await this.rolesRepository.update(id, data);
    this.logger.log(`updateRole: id=${id}`);
    return this.toView(updated);
  }

  async deleteRole(id: string, actorId: string): Promise<void> {
    const role = await this.getRole(id);
    if (role.isSystem) {
      throw new BusinessException(
        'System roles cannot be deleted',
        'ROLE_SYSTEM_PROTECTED',
        HttpStatus.FORBIDDEN,
      );
    }
    const userCount = await this.rolesRepository.deleteUnlessAssigned(id);
    if (userCount > 0) {
      throw new BusinessException(
        'Cannot delete a role that is still assigned to users',
        'ROLE_HAS_USERS',
        HttpStatus.CONFLICT,
      );
    }
    this.logger.log(`deleteRole: id=${id}`);
    await this.rbacAudit.recordRolePermissions({
      actorUserId: actorId,
      roleId: id,
      roleSlug: role.slug,
      change: RbacAuditChange.ROLE_DELETED,
      before: role.permissions,
      after: [],
      affectedUserCount: 0,
    });
  }

  async setPermissions(
    id: string,
    permissions: Permission[],
    actorId: string,
  ): Promise<RoleWithPermissions> {
    const role = await this.getRole(id);
    // A system role's grant set is what the super administrator's own authority
    // is made of. Leaving this on the ADMIN role enum alone let one administrator
    // degrade every administrator — an attack on the super administrator that
    // never touches the super administrator's user row.
    await this.assertSuperAdminActorForSystemRole(role.isSystem, actorId);
    this.assertNoAdminLockout(role.slug, permissions);
    const replaced = await this.rolesRepository.replacePermissions(id, permissions, (facts) =>
      this.assertSuperAdminActorForAdminGain(facts, permissions, actorId),
    );
    if (!replaced) {
      throw new EntityNotFoundException('Role', id);
    }
    this.logger.log(`setPermissions: id=${id} count=${permissions.length}`);
    const view = this.toView(replaced.role);
    await this.rbacAudit.recordRolePermissions({
      actorUserId: actorId,
      roleId: id,
      roleSlug: view.slug,
      change: RbacAuditChange.ROLE_PERMISSIONS_SET,
      before: replaced.before,
      after: view.permissions,
      affectedUserCount: replaced.userCount,
    });
    return view;
  }

  // Editing a custom role people already hold is the same escalation as assigning
  // it to them, so gaining admin authority needs the same super administrator.
  private async assertSuperAdminActorForAdminGain(
    facts: RolePermissionWriteFacts,
    permissions: readonly Permission[],
    actorId: string,
  ): Promise<void> {
    if (facts.isSystem || facts.userCount === 0) return;
    if (!gainsAdminClassPermission(facts.before, permissions)) return;
    await this.assertSuperAdminActor(actorId, 'attempted to give an assigned role admin authority');
  }

  private async assertSuperAdminActorForSystemRole(
    isSystem: boolean,
    actorId: string,
  ): Promise<void> {
    if (!isSystem) return;
    await this.assertSuperAdminActor(actorId, 'attempted a system-role permission change');
  }

  private async assertSuperAdminActor(actorId: string, attempt: string): Promise<void> {
    if (await this.rolesRepository.isSuperAdminActor(actorId)) return;
    this.logger.warn(`${SUPER_ADMIN_REFUSED_ACTOR_ACTION}: actor=${actorId} ${attempt}`);
    throw new BusinessException(
      SUPER_ADMIN_REQUIRED_MESSAGE,
      SUPER_ADMIN_REQUIRED_CODE,
      HttpStatus.FORBIDDEN,
    );
  }

  // Refuse to strip the ADMIN system role of ADMIN_PERMISSIONS_MANAGE — that
  // would lock every admin out of role management permanently.
  private assertNoAdminLockout(slug: string, permissions: Permission[]): void {
    if (slug === UserRole.ADMIN && !permissions.includes(Permission.ADMIN_PERMISSIONS_MANAGE)) {
      throw new BusinessException(
        'The ADMIN role must retain ADMIN_PERMISSIONS_MANAGE',
        'ROLE_ADMIN_LOCKOUT',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private extractPermissions(rows: { permission: string }[]): Permission[] {
    const valid = new Set<string>(Object.values(Permission));
    return rows.map((r) => r.permission).filter((p): p is Permission => valid.has(p));
  }

  private toView(role: Role & { permissions: { permission: string }[] }): RoleWithPermissions {
    return {
      id: role.id,
      slug: role.slug,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      isAssignable: role.isAssignable,
      permissions: this.extractPermissions(role.permissions),
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    };
  }
}
