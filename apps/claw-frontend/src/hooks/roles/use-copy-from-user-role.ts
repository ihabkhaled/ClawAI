import { useQuery } from '@tanstack/react-query';

import { UserRole } from '@/enums';
import { rolesRepository } from '@/repositories/admin/roles.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { RoleWithPermissions, UseCopyFromUserRoleResult } from '@/types/role.types';

/**
 * "Copy from User" in the role editor: start a custom role from what every user has, then add or
 * remove. It only fills the checkboxes; Save is still the admin's choice.
 */
export function useCopyFromUserRole(
  isAdmin: boolean,
  role: RoleWithPermissions | null,
  select: (permissions: Set<string>) => void,
): UseCopyFromUserRoleResult {
  const query = useQuery({
    queryKey: queryKeys.adminRoles.lists(),
    queryFn: () => rolesRepository.list(),
    enabled: isAdmin,
    staleTime: 30_000,
  });
  const userRole = query.data?.find((item) => item.isSystem && item.slug === String(UserRole.USER));
  const canCopyFromUser = role !== null && !role.isSystem && userRole !== undefined;

  return {
    canCopyFromUser,
    copyFromUser: () => {
      if (canCopyFromUser) {
        select(new Set(userRole.permissions));
      }
    },
  };
}
