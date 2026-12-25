import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ADMIN_CURATION_QUERY_KEYS } from '@/constants/plugin-admin-curation.constants';
import { pluginAdminCurationRepository } from '@/repositories/plugins/plugin-admin-curation.repository';
import { pluginOAuthAppsRepository } from '@/repositories/plugins/plugin-oauth-apps.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { PutPluginOAuthAppVariables } from '@/types/plugin-oauth-apps.types';

import { usePluginToast } from './use-plugin-toast';

/**
 * The platform apps an admin registered, with save, delete and "check and publish ready
 * platforms". The secret goes up once in a save; no response ever carries it back, so there is
 * nothing to cache, and the caller resets the save once it is done so the secret is not kept.
 */
export function useAdminOAuthApps() {
  const queryClient = useQueryClient();
  const notify = usePluginToast();
  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.plugins.adminOAuthApps() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.plugins.connections() }),
    ]);
  };
  const query = useQuery({
    queryKey: queryKeys.plugins.adminOAuthApps(),
    queryFn: () => pluginOAuthAppsRepository.list(),
  });
  const save = useMutation({
    mutationFn: (variables: PutPluginOAuthAppVariables) =>
      pluginOAuthAppsRepository.put(variables.name, variables.body),
    onSuccess: async () => {
      notify('pluginConnect.admin.toast.saved');
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (name: string) => pluginOAuthAppsRepository.remove(name),
    onSuccess: async () => {
      notify('pluginConnect.admin.toast.deleted');
      await refresh();
    },
  });
  const publish = useMutation({
    mutationFn: (slugs: string[]) => pluginOAuthAppsRepository.publishReady(slugs),
    onSettled: async () => {
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: ADMIN_CURATION_QUERY_KEYS.entries }),
      ]);
    },
  });
  const entries = useQuery({
    queryKey: ADMIN_CURATION_QUERY_KEYS.entries,
    queryFn: () => pluginAdminCurationRepository.listEntries(),
  });
  return { query, save, remove, publish, entries };
}
