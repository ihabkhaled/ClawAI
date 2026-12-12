import { type PurgeOutcome } from '../types/account-deletion.types';

/**
 * Removes rows in bounded batches: `findIds` reads up to `batchSize` ids, `removeIds` deletes them
 * and reports how many went. Stops when nothing is left; stops with `exhausted` when the batch cap
 * is reached first, so a runaway never loops forever and the caller can fail the event for a retry.
 */
export async function purgeInBatches(
  findIds: (take: number) => Promise<string[]>,
  removeIds: (ids: string[]) => Promise<number>,
  batchSize: number,
  maxBatches: number,
): Promise<PurgeOutcome> {
  let removed = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const ids = await findIds(batchSize);
    if (ids.length === 0) {
      return { removed, exhausted: false };
    }
    removed += await removeIds(ids);
    if (ids.length < batchSize) {
      return { removed, exhausted: false };
    }
  }
  return { removed, exhausted: true };
}
