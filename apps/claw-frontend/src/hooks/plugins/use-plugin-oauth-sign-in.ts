import { useMutation } from '@tanstack/react-query';

import { PLUGIN_OAUTH_UNSAFE_URL_CODE } from '@/constants/plugin-oauth.constants';
import { useTranslation } from '@/lib/i18n';
import { pluginOAuthRepository } from '@/repositories/plugins/plugin-oauth.repository';
import { ApiClientError } from '@/services/shared/api-client';
import type { PluginOAuthTarget, UsePluginOAuthSignInReturn } from '@/types/plugin-oauth.types';
import { isHttpsUrl, pluginServerErrorKey } from '@/utilities/plugin-servers.utility';

/** Asks for the provider's sign-in address and leaves for it. Anything but https is refused. */
export function usePluginOAuthSignIn(target: PluginOAuthTarget): UsePluginOAuthSignInReturn {
  const { t } = useTranslation();
  const start = useMutation({
    mutationFn: async () => {
      const { authorizeUrl } = await pluginOAuthRepository.start(target);
      if (!isHttpsUrl(authorizeUrl)) {
        throw new ApiClientError({
          message: 'unsafe sign-in address',
          status: 0,
          code: PLUGIN_OAUTH_UNSAFE_URL_CODE,
        });
      }
      return authorizeUrl;
    },
    onSuccess: (authorizeUrl) => {
      window.location.assign(authorizeUrl);
    },
  });
  return {
    signIn: () => {
      start.mutate();
    },
    isStarting: start.isPending,
    errorMessage: start.error === null ? null : t(pluginServerErrorKey(start.error)),
  };
}
