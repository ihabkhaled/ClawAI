import {
  PLUGIN_CONNECT_REQUESTS_PATH,
  PLUGIN_CONNECT_TIMING_PATH,
} from '@/constants/plugin-connect.constants';
import { apiClient } from '@/services/shared/api-client';
import type {
  PluginConnectDecisionBody,
  PluginConnectDecisionView,
  PluginConnectRequestView,
  PluginConnectTiming,
} from '@/types/plugin-connect.types';

/** The only place the browser talks to the connect-request API. Every call is the signed-in user's own. */
export const pluginConnectRequestsRepository = {
  /** The open questions, for one conversation when it has an id, otherwise all of the user's own. */
  async listPending(conversationId: string | null): Promise<PluginConnectRequestView[]> {
    const response = await apiClient.get<PluginConnectRequestView[]>(
      PLUGIN_CONNECT_REQUESTS_PATH,
      conversationId === null ? undefined : { conversationId },
    );
    return response.data;
  },

  /** How often to ask and how long a finished card stays: admin settings, so the browser never guesses. */
  async timing(): Promise<PluginConnectTiming> {
    const response = await apiClient.get<PluginConnectTiming>(PLUGIN_CONNECT_TIMING_PATH);
    return response.data;
  },

  async decide(id: string, body: PluginConnectDecisionBody): Promise<PluginConnectDecisionView> {
    const response = await apiClient.post<PluginConnectDecisionView>(
      `${PLUGIN_CONNECT_REQUESTS_PATH}/${encodeURIComponent(id)}/decision`,
      body,
    );
    return response.data;
  },
};
