import { AsyncLocalStorage } from 'node:async_hooks';

import { type ClientSurface, knownClientSurface } from '@claw/shared-types';

import type { ClientScope } from '../types/client-surface.types';

/**
 * Which app the current work is for (web, VS Code, command line).
 *
 * ANALYTICS ONLY: it goes on the credit reservation, the quota record and the
 * usage event, and is never read to decide a permission, a limit, a model or a
 * price. A request gets it from the signed token claim
 * (`ClientSurfaceInterceptor`); routed work, which carries no token, gets the
 * value saved when the turn or run was accepted (`TurnClientStore`).
 */
const clientStorage = new AsyncLocalStorage<ClientScope>();

/** Runs `work`, and everything it starts, as work for `surface`. */
export function runWithClientSurface<T>(
  surface: ClientSurface | null | undefined,
  work: () => T,
  version?: string,
): T {
  return clientStorage.run({ client: knownClientSurface(surface), version }, work);
}

/** The current app, or undefined when unknown (nothing is sent or stored for it). */
export function currentClientKind(): ClientSurface | undefined {
  return clientStorage.getStore()?.client;
}

/** The version the current request named, or undefined. */
export function currentClientVersion(): string | undefined {
  return clientStorage.getStore()?.version;
}
