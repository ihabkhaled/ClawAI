import type { ProductFeature } from '@claw/shared-types';
import { useQuery } from '@tanstack/react-query';

import { Permission } from '@/enums/permission.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import { rolesRepository } from '@/repositories/admin/roles.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminRoleFeatureAccessResult } from '@/types/admin-feature-access.types';
import { adminRoleAccessRows } from '@/utilities/admin-feature-access.utility';

/** Which roles may start this feature. Read-only: roles are changed in the role editor. */
export function useAdminRoleFeatureAccess(
  feature: ProductFeature,
): UseAdminRoleFeatureAccessResult {
  const { t } = useTranslation();
  const { isAdmin, can } = usePermissions();
  const canReadRoles = isAdmin && can(Permission.ADMIN_PERMISSIONS_MANAGE);
  const query = useQuery({
    queryKey: queryKeys.adminRoles.lists(),
    queryFn: () => rolesRepository.list(),
    enabled: canReadRoles,
  });

  return {
    t,
    canReadRoles,
    rows: adminRoleAccessRows(query.data ?? [], feature),
    isLoading: query.isLoading,
    isError: query.isError,
    retry: () => void query.refetch(),
  };
}
