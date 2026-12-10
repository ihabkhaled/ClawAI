import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { Permission } from '@/enums';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { providerDefinitionRepository } from '@/repositories/connectors/provider-definition.repository';
import { routerProviderName } from '@/utilities/code-label.utility';

/** Names a registry provider from its connector definition; the endpoint is the connector admin's. */
export function useRouterProviderNames(): (provider: string) => string {
  const { can } = usePermissions();
  const query = useQuery({
    queryKey: ['connector-provider-definitions', ''],
    queryFn: () => providerDefinitionRepository.list(),
    enabled: can(Permission.ADMIN_CONNECTORS_MANAGE),
  });
  const names = useMemo(
    () => new Map((query.data?.data ?? []).map((item) => [item.key, item.displayName])),
    [query.data],
  );
  return useCallback((provider: string) => routerProviderName(provider, names), [names]);
}
