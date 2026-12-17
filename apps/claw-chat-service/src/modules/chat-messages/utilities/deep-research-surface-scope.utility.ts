import { AsyncLocalStorage } from 'node:async_hooks';

import type { DeepResearchSurfaceScope } from '../types/deep-research-surface.types';

const storage = new AsyncLocalStorage<DeepResearchSurfaceScope>();

/** Runs `work`, and everything it starts, as the run of one job's sources. */
export function runWithDeepResearchSources<T>(scope: DeepResearchSurfaceScope, work: () => T): T {
  return storage.run(scope, work);
}

/** The run the current async chain belongs to; undefined for every ordinary request. */
export function currentDeepResearchScope(): DeepResearchSurfaceScope | undefined {
  return storage.getStore();
}

/**
 * The first user message a surface run would store, answered once with what to do instead: update the message already
 * stored at the send (its id stays, so the answers group under it) or, for a re-run, store a new one. Later user
 * messages of the same run are ordinary.
 */
export function takeUserMessageSlot(): DeepResearchSurfaceScope | undefined {
  const scope = storage.getStore();
  if (scope === undefined || scope.consumed) {
    return undefined;
  }
  scope.consumed = true;
  return scope;
}
