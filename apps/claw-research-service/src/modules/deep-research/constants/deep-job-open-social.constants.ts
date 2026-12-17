import { PlatformApiKind } from '../../../generated/prisma';

/**
 * Most open-social API rows (Bluesky, Mastodon instances, Lemmy instances) one job asks in its one academic round.
 * invariant(provider-limit): each row is one to two public requests to a volunteer-run network; a job never fans out
 * wider than this, whatever number of instance rows an admin adds.
 */
export const DEEP_JOB_OPEN_SOCIAL_PLATFORMS = 4;

/** The API kinds the round treats as open social; a Lemmy row counts as a forum, the others as social. */
export const DEEP_JOB_OPEN_SOCIAL_KINDS: ReadonlySet<PlatformApiKind> = new Set([
  PlatformApiKind.BLUESKY_SEARCH,
  PlatformApiKind.MASTODON_TAG,
  PlatformApiKind.LEMMY_SEARCH,
]);
