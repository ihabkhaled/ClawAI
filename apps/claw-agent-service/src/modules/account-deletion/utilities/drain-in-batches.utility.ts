import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_BATCHES,
} from '../constants/account-deletion.constants';

/**
 * Finds one batch of rows, handles it, and repeats until a short batch shows the table is clean.
 * Reaching the cap with rows still left throws, so the broker retries the remainder.
 */
export async function drainInBatches<Row>(
  findRows: () => PromiseLike<Row[]>,
  removeRows: (rows: Row[]) => Promise<number>,
  batchSize: number = ACCOUNT_DELETION_BATCH_SIZE,
): Promise<number> {
  let removed = 0;
  for (let turn = 0; turn < ACCOUNT_DELETION_MAX_BATCHES; turn += 1) {
    const rows = await findRows();
    if (rows.length === 0) return removed;
    removed += await removeRows(rows);
    if (rows.length < batchSize) return removed;
  }
  throw new Error('Account deletion batch limit reached');
}
