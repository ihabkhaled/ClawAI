import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_BATCHES,
} from '../constants/account-deletion.constants';
import type { BatchCount } from '../types/account-deletion.types';

/**
 * Finds one batch of rows, handles it, and repeats until a short batch shows the table is clean.
 * Reaching the cap with rows still left throws, so the broker retries the remainder.
 */
export async function drainInBatches<Row>(
  findRows: () => Promise<Row[]>,
  removeRows: (rows: Row[]) => Promise<BatchCount>,
  batchSize: number = ACCOUNT_DELETION_BATCH_SIZE,
): Promise<number> {
  let removed = 0;
  for (let turn = 0; turn < ACCOUNT_DELETION_MAX_BATCHES; turn += 1) {
    const rows = await findRows();
    if (rows.length === 0) return removed;
    removed += (await removeRows(rows)).count;
    if (rows.length < batchSize) return removed;
  }
  throw new Error('Account deletion batch limit reached');
}
