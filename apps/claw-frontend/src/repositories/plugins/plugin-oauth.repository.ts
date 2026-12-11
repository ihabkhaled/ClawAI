import type { PluginOAuthStartView } from '@claw/shared-types';

import { apiClient } from '@/services/shared/api-client';
import type { PluginOAuthTarget } from '@/types/plugin-oauth.types';

/**
 * Starts a sign-in. `withCredentials` matters: the answer sets the HttpOnly cookie the callback
 * checks, so the sign-in can only be finished by the browser that started it.
 */
export const pluginOAuthRepository = {
  async start({ kind, id }: PluginOAuthTarget): Promise<PluginOAuthStartView> {
    const response = await apiClient.post<PluginOAuthStartView>(
      `/plugins/${kind}/${encodeURIComponent(id)}/oauth/start`,
      {},
      { withCredentials: true },
    );
    return response.data;
  },
};
