import { useQuery } from '@tanstack/react-query';

import { pluginConnectionsRepository } from '@/repositories/plugins/plugin-connections.repository';
import { queryKeys } from '@/repositories/shared/query-keys';

/** Every connectable platform with this user's state. Scoped by the server to the signed-in user. */
export function usePluginConnections() {
  return useQuery({
    queryKey: queryKeys.plugins.connections(),
    queryFn: () => pluginConnectionsRepository.list(),
  });
}
