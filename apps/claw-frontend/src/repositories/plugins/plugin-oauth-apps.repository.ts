import {
  PLUGIN_OAUTH_APPS_PATH,
  PLUGIN_PUBLISH_READY_PATH,
} from '@/constants/plugin-connect.constants';
import { apiClient } from '@/services/shared/api-client';
import type {
  PluginOAuthAppView,
  PluginPublishReadyView,
  PutPluginOAuthAppBody,
} from '@/types/plugin-oauth-apps.types';

function appPath(name: string): string {
  return `${PLUGIN_OAUTH_APPS_PATH}/${encodeURIComponent(name)}`;
}

/**
 * Admin calls (PLUGINS_ADMIN) for the OAuth apps and the bulk publish. The client secret is
 * write-only: it goes up in `put` and no call ever brings it back.
 */
export const pluginOAuthAppsRepository = {
  async list(): Promise<PluginOAuthAppView[]> {
    const response = await apiClient.get<PluginOAuthAppView[]>(PLUGIN_OAUTH_APPS_PATH);
    return response.data;
  },

  async put(name: string, body: PutPluginOAuthAppBody): Promise<PluginOAuthAppView> {
    const response = await apiClient.put<PluginOAuthAppView>(appPath(name), body);
    return response.data;
  },

  async remove(name: string): Promise<void> {
    await apiClient.delete<void>(appPath(name));
  },

  /** Probes the picked platforms and publishes the ones that pass. Bounded on the server. */
  async publishReady(slugs: string[]): Promise<PluginPublishReadyView> {
    const response = await apiClient.post<PluginPublishReadyView>(PLUGIN_PUBLISH_READY_PATH, {
      slugs,
    });
    return response.data;
  },
};
