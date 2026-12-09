import { createHash } from 'node:crypto';

import { ACTIVITY_FEED_USER_HASH_LENGTH } from '../constants/activity-feed.constants';

/** A short stable digest so the watchdog can count per user without learning who the user is. */
export function hashUserId(userId: string): string {
  return createHash('sha256').update(userId).digest('hex').slice(0, ACTIVITY_FEED_USER_HASH_LENGTH);
}
