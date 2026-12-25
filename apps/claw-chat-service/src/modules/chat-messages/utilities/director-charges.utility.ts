import { AsyncLocalStorage } from 'node:async_hooks';

import type { DirectorCharges } from '../types/director-charges.types';

const storage = new AsyncLocalStorage<DirectorCharges>();

export function newDirectorCharges(): DirectorCharges {
  return { requestIds: [], counts: [], keep: false };
}

/** Runs the writing of a story: what it bills is noted on `charges`. */
export function holdDirectorCharges<T>(charges: DirectorCharges, work: () => T): T {
  return storage.run(charges, work);
}

export function noteDirectorRequest(requestId: string): void {
  storage.getStore()?.requestIds.push(requestId);
}

/** Counts plan tokens now, or later when the call is a story that may still come to nothing. */
export function countOrHold(count: () => Promise<void>): Promise<void> {
  const charges = storage.getStore();
  if (charges === undefined) return count();
  charges.counts.push(count);
  return Promise.resolve();
}

/** A kept story is counted like any answer; one the platform pays for is never counted on the plan. */
export async function countKeptStory(charges: DirectorCharges): Promise<void> {
  if (charges.keep) await Promise.allSettled(charges.counts.map((count) => count()));
}
