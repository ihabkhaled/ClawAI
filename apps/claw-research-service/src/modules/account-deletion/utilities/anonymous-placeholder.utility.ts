import { randomUUID } from 'node:crypto';

import { ACCOUNT_DELETION_PLACEHOLDER_PREFIX } from '../constants/account-deletion.constants';

/** A fresh random stand-in for a user id: it cannot be traced back and links no two rows. */
export function anonymousPlaceholder(): string {
  return `${ACCOUNT_DELETION_PLACEHOLDER_PREFIX}${randomUUID()}`;
}
