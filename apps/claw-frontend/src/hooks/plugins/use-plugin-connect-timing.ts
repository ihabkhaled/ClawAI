import { useQuery } from '@tanstack/react-query';

import { pluginConnectRequestsRepository } from '@/repositories/plugins/plugin-connect-requests.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { PluginConnectTiming } from '@/types/plugin-connect.types';

/**
 * The admin timings of the connect card (how often to ask, how long a finished card stays). Read once
 * per page load: undefined until the server has answered, and when it cannot, so nothing polls on a guess.
 */
export function usePluginConnectTiming(): PluginConnectTiming | undefined {
  const query = useQuery({
    queryKey: queryKeys.plugins.connectTiming(),
    queryFn: () => pluginConnectRequestsRepository.timing(),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  return query.data;
}
