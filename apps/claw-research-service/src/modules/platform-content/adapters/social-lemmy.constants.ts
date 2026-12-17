/**
 * Lemmy instances whose public API the post reader may call, by exact host. Each one is also on
 * `PLATFORM_API_FIXED_HOSTS`. All answered `/api/v3/post` and `/api/v3/search` without a sign-in on 2026-12-17.
 * (Instances for KEYWORD SEARCH are rows of the platform registry, not this list.)
 */
export const LEMMY_HOSTS: readonly string[] = [
  'lemmy.world',
  'lemmy.ml',
  'sh.itjust.works',
  'beehaw.org',
  'programming.dev',
  'lemmy.ca',
  'feddit.org',
];
export const LEMMY_POST_ID = /^\d{1,12}$/u;
export const LEMMY_POST_PATH = '/api/v3/post';
export const LEMMY_COMMENTS_PATH = '/api/v3/comment/list';
export const LEMMY_WARNING_NSFW = 'the post is marked as adult content';
