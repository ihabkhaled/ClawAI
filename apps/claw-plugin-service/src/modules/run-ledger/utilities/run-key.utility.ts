import { createHash } from 'node:crypto';

import type { RunKey } from '../types/run-ledger.types';

/** The unique key of the row that elects a run's owning loop for one tool on one target (a hash, never the ids). */
export function ownerKeyOf(key: RunKey): string {
  return createHash('sha256')
    .update([key.userId, key.runId, key.targetKey, key.toolName].join('\u0000'))
    .digest('hex');
}
