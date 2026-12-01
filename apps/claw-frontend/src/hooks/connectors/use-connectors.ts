import { useQuery } from '@tanstack/react-query';

import { Permission } from '@/enums';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { connectorRepository } from '@/repositories/connectors/connector.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { logger } from '@/utilities';

export function useConnectors() {
  const filters: Record<string, unknown> = {};
  const { can } = usePermissions();

  const query = useQuery({
    queryKey: queryKeys.connectors.list(filters),
    queryFn: () => {
      logger.debug({
        component: 'connectors',
        action: 'fetch-connectors',
        message: 'Fetching connectors list',
      });
      return connectorRepository.getConnectors();
    },
    // The server guards GET /connectors with this permission; asking without it is a 403.
    enabled: can(Permission.ADMIN_CONNECTORS_MANAGE),
  });

  return {
    connectors: query.data?.data ?? [],
    total: query.data?.meta.total ?? 0,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}
