import { useEffect } from 'react';

import type { PluginConnectedMessage } from '@/types/plugin-connections.types';
import { listenConnected } from '@/utilities/plugin-connected-channel.utility';

/**
 * Hears the landing page say a sign-in finished, in this browser. It only makes the screen
 * catch up sooner: the server is still the one that knows whether the account is connected.
 */
export function usePluginConnectedSignal(onConnected: (message: PluginConnectedMessage) => void) {
  useEffect(() => listenConnected(onConnected), [onConnected]);
}
