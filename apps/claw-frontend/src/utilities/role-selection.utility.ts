import {
  BUILT_IN_ROLE_LABEL_KEYS,
  BUILT_IN_ROLE_ORDER,
  ROLE_OPTION_ENUM_PREFIX,
  ROLE_OPTION_ID_PREFIX,
} from '@/constants/role-selection.constants';
import { UserRole } from '@/enums';
import type { RoleOption, RoleOptionsInput, RoleSelection } from '@/types/role-selection.types';

function builtInRole(value: string): UserRole | undefined {
  return Object.values(UserRole).find((role) => role === value);
}

/** The custom role an account is on, or null for a built-in role. */
export function customRoleOf(
  roles: RoleOptionsInput['roles'],
  user: { roleId: string | null },
): { id: string; name: string; isAssignable: boolean } | null {
  const found = roles?.find((role) => role.id === user.roleId);
  return found === undefined || found.isSystem ? null : found;
}

/** The picker value of what an account holds now. */
export function currentRoleValue(
  roles: RoleOptionsInput['roles'],
  user: { role: string; roleId: string | null },
): string {
  const custom = customRoleOf(roles, user);
  return custom === null
    ? `${ROLE_OPTION_ENUM_PREFIX}${user.role}`
    : `${ROLE_OPTION_ID_PREFIX}${custom.id}`;
}

/** What the API is sent: `{ role }` for a built-in role, `{ roleId }` for a custom one. */
export function roleSelectionFromValue(value: string): RoleSelection | null {
  if (value.startsWith(ROLE_OPTION_ID_PREFIX)) {
    const roleId = value.slice(ROLE_OPTION_ID_PREFIX.length);
    return roleId === '' ? null : { roleId };
  }
  if (!value.startsWith(ROLE_OPTION_ENUM_PREFIX)) {
    return null;
  }
  const role = builtInRole(value.slice(ROLE_OPTION_ENUM_PREFIX.length));
  return role === undefined ? null : { role };
}

/**
 * The built-in roles (ADMIN only for who may grant it) and every assignable custom role. An
 * account already on a role that cannot be assigned still lists it, so nothing is changed by
 * opening the picker.
 */
export function buildRoleOptions({
  roles,
  canAssignAdmin,
  current,
}: RoleOptionsInput): RoleOption[] {
  const currentValue = current === null ? null : currentRoleValue(roles, current);
  const builtIn: RoleOption[] = BUILT_IN_ROLE_ORDER.filter(
    (role) => role !== UserRole.ADMIN || canAssignAdmin || current?.role === String(UserRole.ADMIN),
  ).map((role) => ({
    value: `${ROLE_OPTION_ENUM_PREFIX}${role}`,
    labelKey: BUILT_IN_ROLE_LABEL_KEYS[role],
    name: null,
    isDisabled: false,
  }));
  const custom: RoleOption[] = (roles ?? [])
    .filter((role) => !role.isSystem)
    .map((role) => ({ role, value: `${ROLE_OPTION_ID_PREFIX}${role.id}` }))
    .filter(({ role, value }) => role.isAssignable || value === currentValue)
    .map(({ role, value }) => ({
      value,
      labelKey: null,
      name: role.name,
      isDisabled: !role.isAssignable,
    }));
  return [...builtIn, ...custom];
}
