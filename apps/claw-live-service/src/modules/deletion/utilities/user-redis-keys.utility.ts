import { HIGHLIGHT_PROBE_COUNTER_KEY_PREFIX } from '../../highlights/media/constants/highlight-source.constants';
import { HIGHLIGHT_PICK_LEASE_KEY_PREFIX } from '../../highlights/tokens/constants/highlight-pick-lease.constants';
import { MEDIA_LINK_QUOTA_KEY_PREFIX } from '../../media-links/constants/media-link.constants';
import { MediaLinkKind } from '../../media-links/enums/media-link-kind.enum';
import { LIVE_HOURLY_KEY_PREFIX } from '../../sessions/constants/live-session.constants';
import { DAY_MS, HOUR_MS, USER_KEY_DAYS, USER_KEY_HOURS } from '../constants/deletion.constants';

/**
 * Every Redis key that is named by a user id and can still exist: the pick lease, the Highlight
 * probe counter and the media-link counters of the last days, and the hourly session counters of the
 * last hours. A fixed list built from the same prefixes the writers use, never a key scan.
 */
export function userRedisKeys(userId: string, now: Date): string[] {
  const keys = [`${HIGHLIGHT_PICK_LEASE_KEY_PREFIX}${userId}`];
  for (let back = 0; back < USER_KEY_DAYS; back += 1) {
    const day = new Date(now.getTime() - back * DAY_MS).toISOString().slice(0, 10);
    keys.push(`${HIGHLIGHT_PROBE_COUNTER_KEY_PREFIX}${day}:${userId}`);
    for (const kind of [MediaLinkKind.DESCRIBE, MediaLinkKind.FETCH, 'bytes']) {
      keys.push(`${MEDIA_LINK_QUOTA_KEY_PREFIX}${kind}:${day}:${userId}`);
    }
  }
  const hour = Math.floor(now.getTime() / HOUR_MS);
  for (let back = 0; back < USER_KEY_HOURS; back += 1) {
    keys.push(`${LIVE_HOURLY_KEY_PREFIX}${userId}:${String(hour - back)}`);
  }
  return keys;
}
