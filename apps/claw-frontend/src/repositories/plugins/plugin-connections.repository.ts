import { PLUGIN_CONNECTIONS_PATH } from '@/constants/plugin-connect.constants';
import { apiClient } from '@/services/shared/api-client';
import type {
  PluginConnectionToolView,
  PluginConnectionView,
  PluginPermissionBody,
} from '@/types/plugin-connections.types';

function connectionPath(slug: string): string {
  return `${PLUGIN_CONNECTIONS_PATH}/${encodeURIComponent(slug)}`;
}

/** The only place the browser talks to the connections API. The owner is always the signed-in user. */
export const pluginConnectionsRepository = {
  async list(): Promise<PluginConnectionView[]> {
    const response = await apiClient.get<PluginConnectionView[]>(PLUGIN_CONNECTIONS_PATH);
    return response.data;
  },

  async setPermission(
    slug: string,
    body: PluginPermissionBody,
  ): Promise<PluginConnectionToolView[]> {
    const response = await apiClient.patch<PluginConnectionToolView[]>(
      `${connectionPath(slug)}/permissions`,
      body,
    );
    return response.data;
  },

  /** DELETE answers 204: the account is signed out and its credential is gone. */
  async disconnect(slug: string): Promise<void> {
    await apiClient.delete<void>(connectionPath(slug));
  },
};
