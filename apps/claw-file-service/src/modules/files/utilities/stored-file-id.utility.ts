import { createHash } from 'node:crypto';

import { STORED_FILE_ID_LENGTH } from '../constants/stored-file-id.constants';

/**
 * The row id of a store its maker may send twice: the same owner, key and bytes always give the same id, so the
 * primary key itself keeps a second copy out, on any replica and after a restart. Without a key the id is a new one.
 */
export function storedFileId(
  userId: string,
  idempotencyKey: string | undefined,
  bytes: Buffer,
): string | undefined {
  if (idempotencyKey === undefined) {
    return undefined;
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([userId, idempotencyKey]))
    .update(bytes)
    .digest('hex');
  return `c${digest}`.slice(0, STORED_FILE_ID_LENGTH);
}
