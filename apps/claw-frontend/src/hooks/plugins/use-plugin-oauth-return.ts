import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { pluginServersRepository } from '@/repositories/plugins/plugin-servers.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UsePluginOAuthReturnState } from '@/types/plugin-oauth.types';
import {
  oauthNotice,
  parseOAuthReturn,
  withoutOAuthReturn,
} from '@/utilities/plugin-oauth.utility';

/**
 * Reads the sign-in result from the address once, then removes it from the address. The message
 * stays until the user closes it. The server list is read only to name the server that signed in.
 */
export function usePluginOAuthReturn(): UsePluginOAuthReturnState {
  const { t } = useTranslation();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [result, setResult] = useState(() => parseOAuthReturn(searchParams));
  const serverId = result?.serverId ?? null;
  const servers = useQuery({
    queryKey: queryKeys.plugins.servers(),
    queryFn: () => pluginServersRepository.list(),
    enabled: serverId !== null,
  });

  useEffect(() => {
    if (parseOAuthReturn(searchParams) !== null) {
      router.replace(withoutOAuthReturn(pathname, searchParams.toString()), { scroll: false });
    }
  }, [searchParams, pathname, router]);

  const serverName = servers.data?.servers.find((server) => server.id === serverId)?.name;
  return {
    notice: result === null ? null : oauthNotice(result, serverName, t),
    dismissLabel: t('pluginsOAuth.result.dismiss'),
    dismiss: () => {
      setResult(null);
    },
  };
}
