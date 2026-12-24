import { PLUGIN_CONNECTED_CHANNEL } from '@/constants/plugin-connect.constants';
import type { PluginConnectedMessage } from '@/types/plugin-connections.types';

function isConnectedMessage(value: unknown): value is PluginConnectedMessage {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record.slug === 'string' && typeof record.connected === 'boolean';
}

/** Tells every page of this browser that a sign-in finished. Same-origin only; a message carries no secret. */
export function announceConnected(message: PluginConnectedMessage): void {
  if (typeof BroadcastChannel === 'undefined') {
    return;
  }
  const channel = new BroadcastChannel(PLUGIN_CONNECTED_CHANNEL);
  channel.postMessage(message);
  channel.close();
}

/** Listens for those messages. Returns the way to stop listening. */
export function listenConnected(onMessage: (message: PluginConnectedMessage) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') {
    return () => undefined;
  }
  const channel = new BroadcastChannel(PLUGIN_CONNECTED_CHANNEL);
  channel.onmessage = (event: MessageEvent<unknown>): void => {
    if (isConnectedMessage(event.data)) {
      onMessage(event.data);
    }
  };
  return () => {
    channel.close();
  };
}
