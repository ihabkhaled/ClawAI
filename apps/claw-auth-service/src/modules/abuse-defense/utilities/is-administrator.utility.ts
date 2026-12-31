import { UserRole } from '../../../common/enums';

/** An administrator account is never blocked automatically, by account or by device (ADR-233, ADR-282). */
export function isAdministrator(user: { role: string; isSuperAdmin: boolean }): boolean {
  return user.role === UserRole.ADMIN || user.isSuperAdmin;
}
