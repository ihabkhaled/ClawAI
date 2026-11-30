import type { ClientSurface } from '@claw/shared-types';

/** The app the current async chain works for; undefined when unknown. */
export type ClientScope = { readonly client: ClientSurface | undefined };

/** The slice of `RedisService` the turn-client store uses. */
export type TurnClientRedisPort = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
};
