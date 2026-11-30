import { HttpStatus } from '@nestjs/common';
import { UserRole } from '../../../common/enums';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { type RoleRowWithPermissions } from '../../roles/types/roles.types';
import { ROLE_NOT_ASSIGNABLE_CODE } from '../constants/user-admin.constants';
import { type AssignedRole, type RoleSelection } from '../types/user-role.types';

/** The selection in a request body, or null when it names no role. A role id wins over an enum. */
export function toRoleSelection(input: { role?: UserRole; roleId?: string }): RoleSelection | null {
  if (input.roleId !== undefined) {
    return { roleId: input.roleId };
  }
  return input.role === undefined ? null : { role: input.role };
}

/**
 * The `users.role` value stored for a role picked by id. Only the ADMIN SYSTEM role makes an
 * administrator: every custom role stores USER, so the token's ADMIN bypass is never reachable
 * through the role editor.
 */
export function storedUserRoleFor(role: { slug: string; isSystem: boolean }): UserRole {
  return role.isSystem && role.slug === UserRole.ADMIN ? UserRole.ADMIN : UserRole.USER;
}

/** The two columns to write for a selection. Refuses an unknown or unassignable role id. */
export function resolveAssignedRole(
  selection: RoleSelection,
  target: RoleRowWithPermissions | null,
): AssignedRole {
  const grants = target?.permissions.map((grant) => grant.permission) ?? [];
  if (selection.roleId === undefined) {
    return {
      role: selection.role,
      roleId: target?.id ?? null,
      roleSlug: target?.slug ?? null,
      permissions: grants,
    };
  }
  if (!target) {
    throw new EntityNotFoundException('Role', selection.roleId);
  }
  if (!target.isSystem && !target.isAssignable) {
    throw new BusinessException(
      'This role cannot be assigned to users',
      ROLE_NOT_ASSIGNABLE_CODE,
      HttpStatus.BAD_REQUEST,
    );
  }
  return {
    role: storedUserRoleFor(target),
    roleId: target.id,
    roleSlug: target.slug,
    permissions: grants,
  };
}
