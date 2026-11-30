import { useQuery } from '@tanstack/react-query';

import { Permission } from '@/enums/permission.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { rolesRepository } from '@/repositories/admin/roles.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseRoleOptionsResult } from '@/types/role-selection.types';

/**
 * The role list the user pickers are built from. Without it (no role permission) a built-in
 * choice could silently replace a custom role, so the edit pickers are disabled.
 */
export function useRoleOptions(): UseRoleOptionsResult {
  const { isAdmin, can } = usePermissions();
  const canRead = isAdmin && can(Permission.ADMIN_PERMISSIONS_MANAGE);
  const query = useQuery({
    queryKey: queryKeys.adminRoles.lists(),
    queryFn: () => rolesRepository.list(),
    enabled: canRead,
    staleTime: 30_000,
  });

  return {
    roles: query.data ?? null,
    isUnavailable: !canRead || query.isError,
    isLoading: query.isLoading,
  };
}
