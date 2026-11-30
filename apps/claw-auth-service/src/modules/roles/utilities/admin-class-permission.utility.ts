import { UserRole } from '../../../common/enums';
import {
  ADMIN_CLASS_PERMISSION_PREFIX,
  ADMIN_CLASS_PERMISSIONS_WITHOUT_PREFIX,
} from '../constants/admin-class-permission.constants';

export function isAdminClassPermission(permission: string): boolean {
  return (
    permission.startsWith(ADMIN_CLASS_PERMISSION_PREFIX) ||
    ADMIN_CLASS_PERMISSIONS_WITHOUT_PREFIX.includes(permission)
  );
}

/** True when holding this role is administrator-class: the ADMIN enum, or any admin permission. */
export function isAdminClassRole(role: { role: string; permissions: readonly string[] }): boolean {
  return role.role === UserRole.ADMIN || role.permissions.some(isAdminClassPermission);
}

/** True when `after` holds an admin permission that `before` did not. */
export function gainsAdminClassPermission(
  before: readonly string[],
  after: readonly string[],
): boolean {
  const held = new Set(before);
  return after.some((permission) => !held.has(permission) && isAdminClassPermission(permission));
}
