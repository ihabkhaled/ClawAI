import { useCallback } from 'react';

import { ROUTES } from '@/constants/routes.constants';
import { openConnectionsPage } from '@/utilities/plugin-connect-window.utility';

import { usePlatformConnectionsAvailable } from './use-platform-connections-available';

/**
 * The "Platform connections" row of the composer's + menu. It shows only to a user whose plan
 * and role allow plugins, and opens the page in its own tab so the message being written stays put.
 */
export function usePlatformConnectionsLink(onDone: () => void) {
  const available = usePlatformConnectionsAvailable();
  const open = useCallback((): void => {
    onDone();
    openConnectionsPage(ROUTES.PLUGINS_CONNECTIONS);
  }, [onDone]);
  return { available, open };
}
