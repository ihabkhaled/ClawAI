import type { AdminUserEditFormValues } from '@/lib/validation/admin-user.schema';
import type { AdminUser, AdminUserUpdateRequest } from '@/types';
import type { RoleOptionsInput } from '@/types/role-selection.types';
import { currentRoleValue, roleSelectionFromValue } from '@/utilities/role-selection.utility';

export function editUserFormValues(
  user: AdminUser | null,
  roles: RoleOptionsInput['roles'],
): AdminUserEditFormValues {
  return {
    username: user?.username ?? '',
    firstName: user?.firstName ?? '',
    lastName: user?.lastName ?? '',
    phone: user?.phone ?? '',
    role: user === null ? '' : currentRoleValue(roles, user),
  };
}

/**
 * The update body. A phone or role is sent only when it changed: re-sending the stored phone
 * would be a write for nothing, and re-sending a role could end sessions or replace a custom
 * role. Without the role list no role is ever sent.
 */
export function buildAdminUserUpdate(
  user: AdminUser,
  values: AdminUserEditFormValues,
  roles: RoleOptionsInput['roles'],
): AdminUserUpdateRequest {
  const nextPhone = values.phone === '' ? null : values.phone;
  const hasNewRole = roles !== null && values.role !== currentRoleValue(roles, user);
  return {
    username: values.username,
    firstName: values.firstName === '' ? null : values.firstName,
    lastName: values.lastName === '' ? null : values.lastName,
    ...(nextPhone === (user.phone ?? null) ? {} : { phone: nextPhone }),
    ...(hasNewRole ? roleSelectionFromValue(values.role) : {}),
  };
}
