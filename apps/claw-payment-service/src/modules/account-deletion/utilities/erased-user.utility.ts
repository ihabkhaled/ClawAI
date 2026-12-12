import { createHash } from 'node:crypto';

import { ERASED_USER_ID_PREFIX } from '../constants/account-deletion.constants';

/**
 * The stand-in for a deleted user on the ledger rows that are kept. One-way (SHA-256 of the event
 * id and the user id, so the id cannot be read back) and stable for the same deletion, so every
 * round of the same event writes the same value and a user's kept rows still group together.
 */
export function erasedUserId(eventId: string, userId: string): string {
  const digest = createHash('sha256').update(`${eventId}:${userId}`).digest('hex');
  return `${ERASED_USER_ID_PREFIX}${digest.slice(0, 32)}`;
}
