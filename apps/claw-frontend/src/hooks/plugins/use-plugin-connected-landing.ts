import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

import { useTranslation } from '@/lib/i18n';
import { pluginConnectionsRepository } from '@/repositories/plugins/plugin-connections.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UsePluginConnectedLandingReturn } from '@/types/plugin-connections.types';
import { announceConnected } from '@/utilities/plugin-connected-channel.utility';
import { parseConnectedLanding } from '@/utilities/plugin-connected-landing.utility';

import { usePluginConnectTiming } from './use-plugin-connect-timing';

/**
 * The page the provider sends the user back to. It tells the page that opened the sign-in
 * (same browser, same origin), then tries to close its own tab after the admin's
 * connections.closeDelayMs (never, when the server's timings are not known). If the browser refuses,
 * the text on the page already says what to do.
 */
export function usePluginConnectedLanding(): UsePluginConnectedLandingReturn {
  const { t } = useTranslation();
  const { slug, connected } = parseConnectedLanding(useSearchParams());
  const closeDelayMs = usePluginConnectTiming()?.closeDelayMs;
  const connections = useQuery({
    queryKey: queryKeys.plugins.connections(),
    queryFn: () => pluginConnectionsRepository.list(),
    enabled: slug !== null,
    retry: false,
  });

  useEffect(() => {
    if (slug === null) {
      return undefined;
    }
    announceConnected({ slug, connected });
    return undefined;
  }, [slug, connected]);

  useEffect(() => {
    if (slug === null || closeDelayMs === undefined) {
      return undefined;
    }
    const timer = setTimeout(() => {
      window.close();
    }, closeDelayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [slug, closeDelayMs]);

  const platformName = connections.data?.find((item) => item.slug === slug)?.name ?? null;
  return { t, platformName, connected };
}
