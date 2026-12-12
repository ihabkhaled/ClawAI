import { createHash } from 'node:crypto';

import {
  ACCOUNT_DELETION_PLACEHOLDER_LENGTH,
  ACCOUNT_DELETION_PLACEHOLDER_PREFIX,
} from '../constants/account-deletion.constants';

/**
 * The stand-in for a deleted user on rows that are kept. It comes from the deletion event id, which
 * is random and stored nowhere else here, so it cannot be turned back into the account id, and the
 * repeat deliveries of the same event give every row of that user the same stand-in.
 */
export function deletedUserPlaceholder(eventId: string): string {
  const digest = createHash('sha256').update(eventId).digest('hex');
  return `${ACCOUNT_DELETION_PLACEHOLDER_PREFIX}${digest.slice(0, ACCOUNT_DELETION_PLACEHOLDER_LENGTH)}`;
}
