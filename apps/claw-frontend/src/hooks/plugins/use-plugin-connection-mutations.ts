import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { pluginConnectionsRepository } from '@/repositories/plugins/plugin-connections.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { startPlatformConnection } from '@/services/plugins/plugin-connect.service';
import type { PluginPermissionVariables } from '@/types/plugin-connections.types';

/**
 * Connect, disconnect and set a permission. Each one makes the connections list, the installs,
 * the `@` picker and any waiting chat card stale, so every screen catches up.
 */
export function usePluginConnectionMutations() {
  const queryClient = useQueryClient();
  const refresh = useCallback(async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.plugins.connections() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.plugins.installsRoot() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.plugins.mentionsRoot() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.plugins.connectPendingRoot() }),
    ]);
  }, [queryClient]);

  const connect = useMutation({
    mutationFn: (slug: string) => startPlatformConnection(slug),
    onSettled: refresh,
  });
  const disconnect = useMutation({
    mutationFn: (slug: string) => pluginConnectionsRepository.disconnect(slug),
    onSettled: refresh,
  });
  const permission = useMutation({
    mutationFn: (variables: PluginPermissionVariables) =>
      pluginConnectionsRepository.setPermission(variables.slug, variables.body),
    onSettled: refresh,
  });
  return { connect, disconnect, permission };
}
